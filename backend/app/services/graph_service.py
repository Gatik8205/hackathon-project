"""
Fraud Network Graph Intelligence service.
Place at: app/services/graph_service.py

Builds a graph linking fraud reports via shared phone numbers, device IDs,
bank accounts, and UPI IDs, then detects connected clusters as suspected
fraud rings. Uses an in-memory networkx graph persisted to a local JSON file
so reports survive backend restarts/reloads.
"""

import json
import re
from pathlib import Path
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional
import networkx as nx
from app.models.schemas import (
    FraudReportIngest,
    FraudNetworkResponse,
    GraphNode,
    GraphEdge,
)

_graph = nx.Graph()
_records: Dict[str, Dict[str, Any]] = {}
_auto_report_counter = 0
_DATA_DIR = Path(__file__).resolve().parent.parent / "data"
_SAMPLE_DATA_PATH = _DATA_DIR / "sample_fraud_reports.json"
_RUNTIME_DATA_PATH = _DATA_DIR / "runtime_fraud_reports.json"


def _normalize_node_key(id_type: str, value: str) -> str:
    cleaned = value.strip()
    if id_type == "phone":
        digits = re.sub(r"[\s\-()]", "", cleaned)
        if digits.startswith("+91") and len(digits) == 13:
            digits = digits[3:]
        elif digits.startswith("91") and len(digits) == 12:
            digits = digits[2:]
        return digits
    return cleaned


def _add_report_to_graph(report: FraudReportIngest, extra_meta: Optional[Dict[str, Any]] = None) -> None:
    report_node = f"report:{report.report_id}"
    meta: Dict[str, Any] = {}
    if report.complaint_text:
        meta["complaint_text"] = report.complaint_text
    if report.location:
        meta["location"] = report.location
    if report.amount_lost is not None:
        meta["amount_lost"] = report.amount_lost
    if report.date:
        meta["date"] = report.date
    if extra_meta:
        meta.update({k: v for k, v in extra_meta.items() if v is not None})

    _graph.add_node(report_node, type="report", label=f"Report {report.report_id}", meta=meta or None)

    identifiers = {
        "phone": report.phone_number,
        "device": report.device_id,
        "account": report.bank_account,
        "upi": report.upi_id,
    }

    for id_type, value in identifiers.items():
        cleaned = value.strip() if isinstance(value, str) else ""
        if cleaned:
            node_id = f"{id_type}:{_normalize_node_key(id_type, cleaned)}"
            if not _graph.has_node(node_id):
                _graph.add_node(node_id, type=id_type, label=cleaned, meta=None)
            _graph.add_edge(report_node, node_id, relation=f"has_{id_type}")


def _save_runtime_records() -> None:
    _RUNTIME_DATA_PATH.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = _RUNTIME_DATA_PATH.with_suffix(".json.tmp")
    with tmp_path.open("w", encoding="utf-8") as f:
        json.dump(list(_records.values()), f, indent=2)
    tmp_path.replace(_RUNTIME_DATA_PATH)


def _load_runtime_records() -> None:
    global _auto_report_counter
    if not _RUNTIME_DATA_PATH.exists():
        return
    try:
        with _RUNTIME_DATA_PATH.open("r", encoding="utf-8") as f:
            items = json.load(f)
    except Exception:
        return
    if not isinstance(items, list):
        return

    max_auto = 0
    for item in items:
        if not isinstance(item, dict) or "report" not in item:
            continue
        report = FraudReportIngest(**item["report"])
        extra_meta = item.get("extra_meta")
        _records[report.report_id] = {"report": report.model_dump(), "extra_meta": extra_meta}
        _add_report_to_graph(report, extra_meta=extra_meta)
        m = re.fullmatch(r"AUTO(\d+)", report.report_id)
        if m:
            max_auto = max(max_auto, int(m.group(1)))
    _auto_report_counter = max_auto


def ingest_report(report: FraudReportIngest, extra_meta: Optional[Dict[str, Any]] = None, persist: bool = True) -> None:
    _add_report_to_graph(report, extra_meta=extra_meta)
    _records[report.report_id] = {
        "report": report.model_dump(),
        "extra_meta": extra_meta,
    }
    if persist:
        _save_runtime_records()


def ingest_batch(reports: List[FraudReportIngest]) -> None:
    for r in reports:
        ingest_report(r, persist=False)
    if reports:
        _save_runtime_records()


def load_sample_reports() -> int:
    """Ingest bundled sample fraud reports into the graph."""
    with _SAMPLE_DATA_PATH.open("r", encoding="utf-8") as f:
        raw_reports = json.load(f)
    reports = [FraudReportIngest(**item) for item in raw_reports]
    ingest_batch(reports)
    return len(reports)


def auto_ingest_from_detection(
    phone_number: Optional[str],
    source: str,
    scam_type: Optional[str] = None,
    complaint_text: Optional[str] = None,
) -> Optional[str]:
    """
    Auto-generates and ingests a fraud report from a live detection event
    (Citizen Fraud Shield or Scam Session Detector), keyed on phone number.

    Only called when a request is classified as a likely/possible scam AND
    a phone number was provided — this is what connects the standalone
    detection tools into the fraud network graph in real time.

    Returns the generated report_id, or None if no phone number was given
    (nothing to link on, so we skip ingestion rather than creating an
    orphaned node).
    """
    global _auto_report_counter

    cleaned_phone = phone_number.strip() if isinstance(phone_number, str) else ""
    if not cleaned_phone:
        return None

    _auto_report_counter += 1
    report_id = f"AUTO{_auto_report_counter:03d}"

    report = FraudReportIngest(
        report_id=report_id,
        phone_number=cleaned_phone,
        complaint_text=complaint_text or f"Auto-detected via {source}" + (f" ({scam_type})" if scam_type else ""),
        date=datetime.now(timezone.utc).isoformat(),
    )
    ingest_report(
        report,
        extra_meta={
            "source": source,
            "scam_type": scam_type,
        },
    )
    return report_id


def get_network() -> FraudNetworkResponse:
    nodes = [
        GraphNode(
            id=n,
            type=data.get("type", "unknown"),
            label=data.get("label", n),
            meta=data.get("meta"),
        )
        for n, data in _graph.nodes(data=True)
    ]
    edges = [
        GraphEdge(source=u, target=v, relation=data.get("relation", "linked"))
        for u, v, data in _graph.edges(data=True)
    ]

    # Connected components with more than one report node = suspected shared
    # infrastructure fraud ring (e.g. same UPI ID used across multiple victims)
    high_risk_clusters = []
    for component in nx.connected_components(_graph):
        report_ids = [
            n.split("report:")[1] for n in component if n.startswith("report:")
        ]
        if len(report_ids) > 1:
            high_risk_clusters.append(report_ids)

    return FraudNetworkResponse(
        nodes=nodes,
        edges=edges,
        clusters_detected=nx.number_connected_components(_graph),
        high_risk_clusters=high_risk_clusters,
    )


def reset_graph() -> None:
    """Clear the graph and persisted runtime reports."""
    global _graph, _records, _auto_report_counter
    _graph = nx.Graph()
    _records = {}
    _auto_report_counter = 0
    if _RUNTIME_DATA_PATH.exists():
        _RUNTIME_DATA_PATH.unlink()


_load_runtime_records()
