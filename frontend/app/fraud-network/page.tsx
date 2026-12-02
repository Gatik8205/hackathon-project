'use client'

import { useState, useEffect, useCallback, useMemo } from 'react'
import { Loader2, AlertTriangle, RefreshCw, Network, Trash2, Plus } from 'lucide-react'
import { PageHeader, Card } from '@/components/ui'
import { api, FraudNetworkResponse, GraphNode } from '@/lib/api'
import FraudGraph from '@/components/FraudGraph'

const LEGEND = [
  { type: 'report', label: 'Fraud report', color: '#B23A3A' },
  { type: 'phone', label: 'Phone number', color: '#C9A34E' },
  { type: 'device', label: 'Device ID', color: '#1E3A5F' },
  { type: 'account', label: 'Bank account', color: '#0B1F3A' },
  { type: 'upi', label: 'UPI ID', color: '#7A8B99' },
]

const TYPE_LABELS: Record<string, string> = {
  report: 'Fraud report',
  phone: 'Phone number',
  device: 'Device ID',
  account: 'Bank account',
  upi: 'UPI ID',
}

export default function FraudNetworkPage() {
  const [data, setData] = useState<FraudNetworkResponse | null>(null)
  const [selectedNode, setSelectedNode] = useState<GraphNode | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [showAddForm, setShowAddForm] = useState(false)
  const [reportId, setReportId] = useState('')
  const [phoneNumber, setPhoneNumber] = useState('')
  const [upiId, setUpiId] = useState('')
  const [bankAccount, setBankAccount] = useState('')
  const [deviceId, setDeviceId] = useState('')
  const [complaintText, setComplaintText] = useState('')

  const loadNetwork = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await api.getFraudNetwork()
      setData(res)
      setSelectedNode((prev) =>
        prev ? res.nodes.find((n) => n.id === prev.id) ?? null : null
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load fraud network.')
    } finally {
      setLoading(false)
    }
  }, [])

  async function handleSeedSample() {
    setBusy(true)
    setError(null)
    try {
      await api.seedFraudNetwork()
      await loadNetwork()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load sample fraud reports.')
    } finally {
      setBusy(false)
    }
  }

  async function handleReset() {
    setBusy(true)
    setError(null)
    setSelectedNode(null)
    try {
      await api.resetFraudNetwork()
      await loadNetwork()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not clear fraud network.')
    } finally {
      setBusy(false)
    }
  }

  async function handleAddReport(e: React.FormEvent) {
    e.preventDefault()
    const hasIdentifier = [phoneNumber, upiId, bankAccount, deviceId].some((v) => v.trim())
    if (!hasIdentifier) {
      setError('Enter at least one identifier (phone, UPI ID, bank account, or device ID) to link the report.')
      return
    }
    setBusy(true)
    setError(null)
    const generatedId =
      reportId.trim() || `MAN${String(reportCount + 1).padStart(3, '0')}`
    try {
      await api.ingestFraudReports([
        {
          report_id: generatedId,
          phone_number: phoneNumber.trim() || undefined,
          upi_id: upiId.trim() || undefined,
          bank_account: bankAccount.trim() || undefined,
          device_id: deviceId.trim() || undefined,
          complaint_text: complaintText.trim() || undefined,
          date: new Date().toISOString().slice(0, 10),
        },
      ])
      setReportId('')
      setPhoneNumber('')
      setUpiId('')
      setBankAccount('')
      setDeviceId('')
      setComplaintText('')
      setShowAddForm(false)
      await loadNetwork()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not ingest fraud report.')
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    loadNetwork()
  }, [loadNetwork])

  const connectedNodes = useMemo(() => {
    if (!data || !selectedNode) return []
    const neighborIds = new Set<string>()
    for (const edge of data.edges) {
      if (edge.source === selectedNode.id) neighborIds.add(edge.target)
      if (edge.target === selectedNode.id) neighborIds.add(edge.source)
    }
    return data.nodes.filter((n) => neighborIds.has(n.id))
  }, [data, selectedNode])

  const reportCount = data ? data.nodes.filter((n) => n.type === 'report').length : 0

  return (
    <div>
      <PageHeader
        eyebrow="Fraud Network Intelligence"
        title="Connected fraud reports"
        description="Reports linked by shared phone numbers, devices, bank accounts, or UPI IDs reveal coordinated fraud rings that isolated reports would miss."
      />

      <div className="px-10 py-8">
        <div className="flex items-center justify-between mb-6 max-w-4xl flex-wrap gap-4">
          <div className="flex gap-6">
            {data && (
              <>
                <Stat label="Reports ingested" value={reportCount} />
                <Stat label="Clusters detected" value={data.clusters_detected} />
                <Stat
                  label="High-risk rings"
                  value={data.high_risk_clusters.length}
                  highlight={data.high_risk_clusters.length > 0}
                />
              </>
            )}
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <button
              onClick={() => setShowAddForm((prev) => !prev)}
              disabled={loading || busy}
              className="inline-flex items-center gap-1.5 text-sm bg-navy text-cream px-3 py-1.5 rounded-sm hover:bg-navy-light transition-colors disabled:opacity-40"
            >
              <Plus size={14} />
              Add report
            </button>
            <button
              onClick={handleSeedSample}
              disabled={loading || busy}
              className="inline-flex items-center gap-2 text-sm text-navy/70 hover:text-navy border border-navy/20 px-3 py-1.5 rounded-sm hover:border-brass transition-colors disabled:opacity-40"
            >
              <Network size={14} />
              Load sample reports
            </button>
            {data && data.nodes.length > 0 && (
              <button
                onClick={handleReset}
                disabled={loading || busy}
                className="inline-flex items-center gap-2 text-sm text-navy/60 hover:text-alert border border-navy/20 px-3 py-1.5 rounded-sm hover:border-alert/40 transition-colors disabled:opacity-40"
              >
                <Trash2 size={14} />
                Clear graph
              </button>
            )}
            <button
              onClick={loadNetwork}
              disabled={loading || busy}
              className="inline-flex items-center gap-2 text-sm text-navy/60 hover:text-navy border border-navy/20 px-3 py-1.5 rounded-sm hover:border-brass transition-colors disabled:opacity-40"
            >
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Refresh
            </button>
          </div>
        </div>

        {showAddForm && (
          <Card className="mb-6 max-w-4xl">
            <p className="text-xs uppercase tracking-wide text-navy/50 font-semibold mb-3">
              Ingest fraud report
            </p>
            <form onSubmit={handleAddReport} className="space-y-3">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <input
                  value={reportId}
                  onChange={(e) => setReportId(e.target.value)}
                  placeholder={`Report ID (auto: MAN${String(reportCount + 1).padStart(3, '0')})`}
                  className="border border-navy/20 rounded-sm px-3 py-2 text-sm bg-white focus:border-brass outline-none placeholder:text-navy/35"
                />
                <input
                  value={phoneNumber}
                  onChange={(e) => setPhoneNumber(e.target.value)}
                  placeholder="Phone number (e.g. 9946578305)"
                  className="border border-navy/20 rounded-sm px-3 py-2 text-sm bg-white focus:border-brass outline-none placeholder:text-navy/35"
                />
                <input
                  value={upiId}
                  onChange={(e) => setUpiId(e.target.value)}
                  placeholder="UPI ID (e.g. scammer@upi)"
                  className="border border-navy/20 rounded-sm px-3 py-2 text-sm bg-white focus:border-brass outline-none placeholder:text-navy/35"
                />
                <input
                  value={bankAccount}
                  onChange={(e) => setBankAccount(e.target.value)}
                  placeholder="Bank account (e.g. ACC1001)"
                  className="border border-navy/20 rounded-sm px-3 py-2 text-sm bg-white focus:border-brass outline-none placeholder:text-navy/35"
                />
                <input
                  value={deviceId}
                  onChange={(e) => setDeviceId(e.target.value)}
                  placeholder="Device ID (e.g. DEV-A1)"
                  className="border border-navy/20 rounded-sm px-3 py-2 text-sm bg-white focus:border-brass outline-none placeholder:text-navy/35"
                />
                <input
                  value={complaintText}
                  onChange={(e) => setComplaintText(e.target.value)}
                  placeholder="Brief note / complaint summary"
                  className="border border-navy/20 rounded-sm px-3 py-2 text-sm bg-white focus:border-brass outline-none placeholder:text-navy/35"
                />
              </div>
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="submit"
                  disabled={busy}
                  className="bg-navy text-cream px-4 py-2 rounded-sm text-sm font-medium hover:bg-navy-light transition-colors disabled:opacity-40"
                >
                  {busy ? 'Saving...' : 'Add to graph'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowAddForm(false)}
                  className="text-sm text-navy/60 hover:text-navy px-3 py-2"
                >
                  Cancel
                </button>
              </div>
            </form>
          </Card>
        )}

        {error && (
          <Card className="border-alert bg-alert/5 mb-6 flex items-start gap-3 max-w-4xl">
            <AlertTriangle size={18} className="text-alert shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-medium text-alert">Action failed</p>
              <p className="text-sm text-navy/60 mt-1">{error}</p>
            </div>
          </Card>
        )}

        <Card className="max-w-4xl">
          {loading ? (
            <div className="h-[480px] flex items-center justify-center text-navy/40">
              <Loader2 size={24} className="animate-spin" />
            </div>
          ) : data && data.nodes.length > 0 ? (
            <FraudGraph
              nodes={data.nodes}
              edges={data.edges}
              selectedNodeId={selectedNode?.id ?? null}
              onSelectNode={setSelectedNode}
            />
          ) : (
            <div className="h-[480px] flex flex-col items-center justify-center text-navy/45 gap-3 text-center px-6">
              <Network size={28} strokeWidth={1.5} />
              <p className="text-sm font-medium text-navy/70">No fraud reports ingested yet.</p>
              <p className="text-xs max-w-md leading-relaxed">
                Flag a call with a phone number in Scam Session Detector or Citizen Fraud Shield,
                click Add report above, or load the bundled sample dataset.
              </p>
              <button
                type="button"
                onClick={handleSeedSample}
                disabled={busy}
                className="mt-1 text-xs text-navy/70 hover:text-navy border border-navy/20 px-3 py-1.5 rounded-sm hover:border-brass transition-colors disabled:opacity-40"
              >
                Load sample fraud reports
              </button>
            </div>
          )}
        </Card>

        <div className="flex gap-5 mt-4 flex-wrap max-w-4xl items-center">
          {LEGEND.map(({ type, label, color }) => (
            <div key={type} className="flex items-center gap-1.5 text-xs text-navy/60">
              <span className="w-2.5 h-2.5 rounded-full inline-block" style={{ background: color }} />
              {label}
            </div>
          ))}
          <div className="flex items-center gap-1.5 text-xs text-navy/60">
            <span className="w-3 h-3 rounded-full inline-block border border-dashed border-alert" />
            Shared link (ring hub)
          </div>
        </div>

        {data && data.nodes.length > 0 && (
          <Card className="mt-6 max-w-4xl">
            {selectedNode ? (
              <div>
                <div className="flex items-center justify-between mb-3">
                  <div>
                    <p className="text-xs uppercase tracking-wide text-navy/50 font-semibold">
                      {TYPE_LABELS[selectedNode.type] ?? selectedNode.type}
                    </p>
                    <h3 className="text-base font-semibold text-navy mt-0.5">
                      {selectedNode.label}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedNode(null)}
                    className="text-xs text-navy/50 hover:text-navy"
                  >
                    Close
                  </button>
                </div>

                {selectedNode.meta && (
                  <div className="space-y-2 mb-4 text-sm text-navy/80">
                    {typeof selectedNode.meta.complaint_text === 'string' && (
                      <p className="leading-relaxed">{selectedNode.meta.complaint_text}</p>
                    )}
                    <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-navy/60">
                      {typeof selectedNode.meta.source === 'string' && (
                        <span>
                          Source:{' '}
                          <strong className="text-navy font-medium">
                            {selectedNode.meta.source.replace(/_/g, ' ')}
                          </strong>
                        </span>
                      )}
                      {typeof selectedNode.meta.scam_type === 'string' && (
                        <span>
                          Type:{' '}
                          <strong className="text-navy font-medium capitalize">
                            {selectedNode.meta.scam_type.replace(/_/g, ' ')}
                          </strong>
                        </span>
                      )}
                      {typeof selectedNode.meta.location === 'string' && (
                        <span>Location: {selectedNode.meta.location}</span>
                      )}
                      {typeof selectedNode.meta.amount_lost === 'number' && (
                        <span>Amount lost: ₹{selectedNode.meta.amount_lost.toLocaleString('en-IN')}</span>
                      )}
                      {typeof selectedNode.meta.date === 'string' && (
                        <span>Date: {selectedNode.meta.date.slice(0, 10)}</span>
                      )}
                    </div>
                  </div>
                )}

                {connectedNodes.length > 0 && (
                  <div>
                    <p className="text-xs uppercase tracking-wide text-navy/50 font-semibold mb-2">
                      Connected {selectedNode.type === 'report' ? 'identifiers' : 'reports'} (
                      {connectedNodes.length})
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {connectedNodes.map((neighbor) => (
                        <button
                          key={neighbor.id}
                          type="button"
                          onClick={() => setSelectedNode(neighbor)}
                          className="text-xs px-2.5 py-1 rounded-sm border border-navy/15 bg-navy/[0.03] hover:border-brass text-navy transition-colors"
                        >
                          <span className="text-navy/50 mr-1">
                            {TYPE_LABELS[neighbor.type] ?? neighbor.type}:
                          </span>
                          {neighbor.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <p className="text-xs text-navy/60">
                Click any node in the graph to inspect its complaint details and linked identifiers.
                Drag nodes to rearrange.
                {data.high_risk_clusters.length === 0 &&
                  ' When two or more flagged reports share the same phone number, device, bank account, or UPI ID, they connect into a high-risk ring.'}
              </p>
            )}
          </Card>
        )}

        {data && data.high_risk_clusters.length > 0 && (
          <Card className="mt-6 max-w-4xl border-alert/30 bg-alert/5">
            <p className="text-xs uppercase tracking-wide text-alert font-semibold mb-3">
              Suspected coordinated fraud rings
            </p>
            <div className="space-y-2">
              {data.high_risk_clusters.map((cluster, i) => (
                <p key={i} className="text-sm text-navy/80">
                  Ring {i + 1}: reports{' '}
                  <span className="font-medium text-navy">{cluster.join(', ')}</span> share
                  identifying infrastructure
                </p>
              ))}
            </div>
          </Card>
        )}
      </div>
    </div>
  )
}

function Stat({
  label,
  value,
  highlight = false,
}: {
  label: string
  value: number
  highlight?: boolean
}) {
  return (
    <div>
      <p className={`font-display text-2xl ${highlight ? 'text-alert' : 'text-navy'}`}>{value}</p>
      <p className="text-xs text-navy/50 uppercase tracking-wide">{label}</p>
    </div>
  )
}
