import Link from 'next/link'
import { MessageCircleWarning, ShieldAlert, ScanLine, Network, ArrowRight } from 'lucide-react'
import { PageHeader, Card } from '@/components/ui'

const FEATURES = [
  {
    href: '/chat',
    icon: MessageCircleWarning,
    title: 'Citizen Fraud Shield',
    description:
      'Describe a suspicious call or message and get an instant risk assessment with clear next steps.',
  },
  {
    href: '/scam-check',
    icon: ShieldAlert,
    title: 'Scam Session Detector',
    description:
      'Classify an active or recorded call transcript for digital arrest and impersonation scam patterns.',
  },
  {
    href: '/currency-check',
    icon: ScanLine,
    title: 'Currency Verification',
    description:
      'Upload a photo of a currency note for a preliminary authenticity check.',
  },
  {
    href: '/fraud-network',
    icon: Network,
    title: 'Fraud Network Intelligence',
    description:
      'Visualize how fraud reports connect through shared phone numbers, devices, and accounts.',
  },
]

export default function HomePage() {
  return (
    <div>
      <PageHeader
        // eyebrow="ET AI Hackathon 2026 · Public Safety"
        title="Digital Public Safety Intelligence"
        description="A unified platform for detecting digital arrest scams, counterfeit currency, and organised fraud networks — shifting law enforcement and citizens from reactive complaint handling to proactive threat detection."
      />

      <div className="grid max-w-5xl grid-cols-1 gap-5 px-10 py-10 md:grid-cols-2">
        {FEATURES.map(({ href, icon: Icon, title, description }) => (
          <Link key={href} href={href}>
            <Card className="h-full transition-colors cursor-pointer hover:border-brass group">
              <div className="flex items-center justify-center w-10 h-10 mb-4 rounded-sm bg-navy/5">
                <Icon size={20} className="text-navy" strokeWidth={1.8} />
              </div>
              <h3 className="mb-2 text-lg font-display text-navy">{title}</h3>
              <p className="mb-4 text-sm leading-relaxed text-navy/60">{description}</p>
              <span className="inline-flex items-center gap-1.5 text-sm font-medium text-brass-dark group-hover:gap-2.5 transition-all">
                Open <ArrowRight size={14} />
              </span>
            </Card>
          </Link>
        ))}
      </div>
    </div>
  )
}
