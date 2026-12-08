/** Validation and status rules. The database repeats them (supabase/migrations, files 100 onwards). */
import type { Announcement, Responsibility } from './types'

export type Errors = Record<string, string>

export function checkResponsibility(r: Partial<Responsibility>): Errors {
  const errors: Errors = {}
  if (!r.title?.trim()) errors.title = 'Title is required.'
  if (!r.department_id) errors.department_id = 'Department is required.'
  if (!r.effective_from) errors.effective_from = 'From date is required.'
  else if (r.effective_to && r.effective_to < r.effective_from) errors.effective_to = 'To date cannot be before the from date.'
  return errors
}

export function checkAnnouncement(a: Partial<Announcement>, today: string): Errors {
  const errors: Errors = {}
  if (!a.kind) errors.kind = 'Type is required.'
  if (!a.title?.trim()) errors.title = 'Title is required.'
  if (!a.body?.trim()) errors.body = 'Text is required.'
  if (a.expires_on && a.expires_on < today) errors.expires_on = 'Expiry date cannot be in the past.'
  return errors
}

export const canEdit = (a: Announcement) => a.status === 'draft'
export const canPublish = (a: Announcement) => a.status === 'draft'
export const canArchive = (a: Announcement) => a.status !== 'archived'
