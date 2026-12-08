import { useState } from 'react'
import { useData } from '@/store/DataContext'
import { useAuth } from '@/store/AuthContext'
import { useToast } from '@/store/ToastContext'
import { Button } from '@/components/ui/Button'
import { Field, Input } from '@/components/ui/Form'
import { Modal } from '@/components/ui/Modal'
import { supabase } from '@/lib/supabase'
import { changePassword } from '@/lib/supabaseAuth'

const EMPTY = { current: '', next: '', confirm: '' }

export function ChangePasswordDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { mutate } = useData()
  const { user } = useAuth()
  const toast = useToast()
  const [pw, setPw] = useState(EMPTY)
  const [error, setError] = useState('')

  const close = () => {
    setPw(EMPTY)
    setError('')
    onClose()
  }
  const set = (key: keyof typeof EMPTY, value: string) => {
    setPw((p) => ({ ...p, [key]: value }))
    setError('')
  }
  const save = async () => {
    if (!user) return
    if (!supabase && pw.current !== user.password) return setError('Current password is incorrect.')
    if (pw.next.length < 6) return setError('New password must be at least 6 characters.')
    if (pw.next !== pw.confirm) return setError('The new passwords do not match.')
    if (supabase) {
      const problem = await changePassword(supabase, user.email, pw.current, pw.next).catch(() => 'Could not change the password.')
      if (problem) return setError(problem)
    }
    mutate((d) => { const u = d.users.find((x) => x.id === user.id); if (u && !supabase) u.password = pw.next }, { action: 'Updated', entity: 'users', detail: `${user.username} changed password` })
    toast.success('Password changed.')
    close()
  }

  return (
    <Modal
      open={open}
      onClose={close}
      size="sm"
      title="Change password"
      subtitle={`Signed in as ${user?.username ?? ''}`}
      footer={<><Button variant="outline" onClick={close}>Cancel</Button><Button onClick={() => void save()} disabled={!pw.current || !pw.next}>Update password</Button></>}
    >
      <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void save() }} noValidate>
        <Field label="Current password"><Input type="password" value={pw.current} onChange={(e) => set('current', e.target.value)} autoComplete="current-password" /></Field>
        <Field label="New password" hint="At least 6 characters"><Input type="password" value={pw.next} onChange={(e) => set('next', e.target.value)} autoComplete="new-password" /></Field>
        <Field label="Confirm new password" error={error}><Input type="password" value={pw.confirm} onChange={(e) => set('confirm', e.target.value)} autoComplete="new-password" invalid={Boolean(error)} /></Field>
        <button type="submit" className="hidden" aria-hidden="true" tabIndex={-1} />
      </form>
    </Modal>
  )
}
