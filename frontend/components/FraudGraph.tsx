'use client'

import { useEffect, useRef } from 'react'
import * as d3 from 'd3'
import { GraphNode, GraphEdge } from '@/lib/api'

interface Props {
  nodes: GraphNode[]
  edges: GraphEdge[]
  selectedNodeId?: string | null
  onSelectNode?: (node: GraphNode | null) => void
  width?: number
  height?: number
}

const TYPE_COLORS: Record<string, string> = {
  report: '#B23A3A',
  phone: '#C9A34E',
  device: '#1E3A5F',
  account: '#0B1F3A',
  upi: '#7A8B99',
}

const RELATION_LABELS: Record<string, string> = {
  has_phone: 'phone',
  has_device: 'device',
  has_account: 'account',
  has_upi: 'UPI',
}

export default function FraudGraph({
  nodes,
  edges,
  selectedNodeId = null,
  onSelectNode,
  width = 760,
  height = 480,
}: Props) {
  const svgRef = useRef<SVGSVGElement>(null)

  useEffect(() => {
    if (!svgRef.current || nodes.length === 0) return

    const svg = d3.select(svgRef.current)
    svg.selectAll('*').remove()

    // Count connections per node so shared infrastructure (degree >= 2) stands out
    const degreeMap = new Map<string, number>()
    for (const e of edges) {
      degreeMap.set(e.source, (degreeMap.get(e.source) ?? 0) + 1)
      degreeMap.set(e.target, (degreeMap.get(e.target) ?? 0) + 1)
    }

    type SimNode = GraphNode & d3.SimulationNodeDatum
    type SimLink = { source: string; target: string; relation: string }

    const simNodes: SimNode[] = nodes.map((n) => ({ ...n }))
    const simLinks: SimLink[] = edges.map((e) => ({ ...e }))

    svg.on('click', () => {
      onSelectNode?.(null)
    })

    const simulation = d3
      .forceSimulation(simNodes)
      .force(
        'link',
        d3
          .forceLink<SimNode, d3.SimulationLinkDatum<SimNode>>(simLinks as any)
          .id((d: any) => d.id)
          .distance(110)
      )
      .force('charge', d3.forceManyBody().strength(-260))
      .force('center', d3.forceCenter(width / 2, height / 2))
      .force('collision', d3.forceCollide().radius(36))

    const link = svg
      .append('g')
      .selectAll('line')
      .data(simLinks)
      .join('line')
      .attr('stroke', (d) => {
        const targetDeg = degreeMap.get(d.target) ?? 0
        const sourceDeg = degreeMap.get(d.source) ?? 0
        return targetDeg > 1 || sourceDeg > 1 ? '#B23A3A' : '#0B1F3A'
      })
      .attr('stroke-opacity', (d) => {
        const targetDeg = degreeMap.get(d.target) ?? 0
        const sourceDeg = degreeMap.get(d.source) ?? 0
        return targetDeg > 1 || sourceDeg > 1 ? 0.35 : 0.18
      })
      .attr('stroke-width', (d) => {
        const targetDeg = degreeMap.get(d.target) ?? 0
        const sourceDeg = degreeMap.get(d.source) ?? 0
        return targetDeg > 1 || sourceDeg > 1 ? 2 : 1.3
      })

    const linkLabel = svg
      .append('g')
      .selectAll('text')
      .data(simLinks)
      .join('text')
      .text((d) => RELATION_LABELS[d.relation] ?? d.relation)
      .attr('font-size', 9)
      .attr('font-family', 'var(--font-inter), sans-serif')
      .attr('fill', '#1A1F2B')
      .attr('opacity', 0.45)
      .attr('text-anchor', 'middle')
      .style('pointer-events', 'none')

    // Outer halo for shared identifier hubs (connected to 2+ reports)
    const hubHalo = svg
      .append('g')
      .selectAll('circle')
      .data(simNodes.filter((n) => n.type !== 'report' && (degreeMap.get(n.id) ?? 0) > 1))
      .join('circle')
      .attr('r', 14)
      .attr('fill', 'none')
      .attr('stroke', '#B23A3A')
      .attr('stroke-width', 1.5)
      .attr('stroke-dasharray', '3 2')
      .attr('opacity', 0.75)
      .style('pointer-events', 'none')

    const node = svg
      .append('g')
      .selectAll('circle')
      .data(simNodes)
      .join('circle')
      .attr('r', (d) => {
        if (d.type === 'report') return 11
        return (degreeMap.get(d.id) ?? 0) > 1 ? 9 : 7
      })
      .attr('fill', (d) => TYPE_COLORS[d.type] ?? '#7A8B99')
      .attr('stroke', (d) => (d.id === selectedNodeId ? '#0B1F3A' : '#F7F5F0'))
      .attr('stroke-width', (d) => (d.id === selectedNodeId ? 3 : 1.8))
      .style('cursor', 'pointer')
      .on('click', (event, d) => {
        event.stopPropagation()
        const original = nodes.find((n) => n.id === d.id) ?? null
        onSelectNode?.(original)
      })
      .call(
        d3
          .drag<SVGCircleElement, SimNode>()
          .on('start', (event, d) => {
            if (!event.active) simulation.alphaTarget(0.3).restart()
            d.fx = d.x
            d.fy = d.y
          })
          .on('drag', (event, d) => {
            d.fx = event.x
            d.fy = event.y
          })
          .on('end', (event, d) => {
            if (!event.active) simulation.alphaTarget(0)
            d.fx = null
            d.fy = null
          }) as any
      )

    node.append('title').text((d) => `${d.type.toUpperCase()}: ${d.label}`)

    const label = svg
      .append('g')
      .selectAll('text')
      .data(simNodes)
      .join('text')
      .text((d) => d.label)
      .attr('font-size', 11)
      .attr('font-weight', (d) =>
        d.type === 'report' || (degreeMap.get(d.id) ?? 0) > 1 ? 600 : 400
      )
      .attr('font-family', 'var(--font-inter), sans-serif')
      .attr('fill', '#1A1F2B')
      .attr('stroke', '#FFFFFF')
      .attr('stroke-width', 3)
      .attr('paint-order', 'stroke')
      .attr('dx', 14)
      .attr('dy', 4)
      .style('pointer-events', 'none')

    const padX = 48
    const padY = 30

    simulation.on('tick', () => {
      for (const d of simNodes) {
        d.x = Math.max(padX, Math.min(width - padX, d.x ?? width / 2))
        d.y = Math.max(padY, Math.min(height - padY, d.y ?? height / 2))
      }

      link
        .attr('x1', (d: any) => d.source.x)
        .attr('y1', (d: any) => d.source.y)
        .attr('x2', (d: any) => d.target.x)
        .attr('y2', (d: any) => d.target.y)

      linkLabel
        .attr('x', (d: any) => (d.source.x + d.target.x) / 2)
        .attr('y', (d: any) => (d.source.y + d.target.y) / 2 - 4)

      hubHalo.attr('cx', (d) => d.x ?? 0).attr('cy', (d) => d.y ?? 0)
      node.attr('cx', (d) => d.x ?? 0).attr('cy', (d) => d.y ?? 0)
      label.attr('x', (d) => d.x ?? 0).attr('y', (d) => d.y ?? 0)
    })

    return () => {
      simulation.stop()
    }
  }, [nodes, edges, selectedNodeId, onSelectNode, width, height])

  return (
    <svg
      ref={svgRef}
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="w-full h-auto"
    />
  )
}
