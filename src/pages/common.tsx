import type { ReactNode } from 'react'
import { Badge, type BadgeTone } from '@/components/ui/Badge'

export function ActiveBadge({ status }: { status: string }) {
  const tone: BadgeTone = status === 'Active' || status === 'Open' ? 'success' : status === 'Inactive' || status === 'Closed' || status === 'Disabled' ? 'neutral' : 'info'
  return <Badge tone={tone} dot>{status}</Badge>
}

export const strong = (text: ReactNode): ReactNode => <span className="font-semibold text-navy-900">{text}</span>

export const sub = (text: ReactNode): ReactNode => <span className="block text-xs text-silver-600">{text}</span>
