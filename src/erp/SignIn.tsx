/** Sign-in screen: brand panel on one side; one tab per account and the form on the other. */
import { useState, type FormEvent } from 'react'
import { AlertCircle, ArrowRight, Building2, Eye, EyeOff, Lock, Mail, Settings2, ShieldCheck, Store } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Form'
import { client } from '@/erp/db'
import { cn } from '@/lib/utils'

/**
 * Demo accounts offered as tabs, so they need not be typed. Read from VITE_DEV_LOGINS
 * ("Role|email|password;…") in .env.local or the host's environment variables, so no
 * password is in the code. Leave it unset for a real (non-demo) deployment: whatever
 * it holds is visible to anyone who opens the site.
 */
const DEV_LOGINS = String(import.meta.env.VITE_DEV_LOGINS ?? '')
  .split(';')
  .map((entry) => entry.split('|').map((part) => part.trim()))
  .filter((parts) => parts.length === 3)
  .map(([role, email, password]) => ({ role, email, password }))

const FEATURES = [
  { icon: Building2, title: 'Company profile' },
  { icon: Store, title: 'Branches & teams' },
  { icon: ShieldCheck, title: 'Security & control' },
  { icon: Settings2, title: 'Settings' },
]

export function SignIn({ message }: { message?: string }) {
  const first = DEV_LOGINS[0]
  const [email, setEmail] = useState(first?.email ?? '')
  const [password, setPassword] = useState(first?.password ?? '')
  const [show, setShow] = useState(Boolean(first))
  const [error, setError] = useState(message ?? '')
  const [info, setInfo] = useState('')
  const [busy, setBusy] = useState(false)
  const current = DEV_LOGINS.find((a) => a.email === email)

  const pick = (account: (typeof DEV_LOGINS)[number]) => {
    setEmail(account.email)
    setPassword(account.password)
    setError('')
    setInfo('')
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setError('')
    setInfo('')
    const { error: failed } = await client().auth.signInWithPassword({ email: email.trim(), password })
    if (failed) setError(!failed.status || failed.status >= 500 ? 'Could not reach the server.' : failed.status === 429 ? 'Too many attempts. Wait a minute.' : 'Invalid email or password.')
    setBusy(false)
  }

  const forgot = async () => {
    if (!email.trim()) return setError('Enter your email first.')
    setError('')
    const { error: failed } = await client().auth.resetPasswordForEmail(email.trim(), { redirectTo: window.location.origin })
    if (failed) setError('Could not send the email. Try again later.')
    else setInfo('If that account exists, a reset link has been emailed.')
  }

  return (
    <div className="app-canvas grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      <section className="relative hidden overflow-hidden bg-[#5a2710] bg-linear-to-br from-[#5a2710] via-[#c4531c] to-[#d6581e] p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <span className="sheen pointer-events-none absolute inset-0" aria-hidden="true" />
        <div className="relative flex items-center gap-3.5">
          <span className="grid h-12 w-12 place-items-center rounded-[14px] bg-white/20 text-[20px] font-black ring-1 ring-white/40">G</span>
          <div>
            <p className="text-xl font-extrabold tracking-[-0.02em]">Ganga</p>
            <p className="text-[11px] font-semibold tracking-[0.2em] text-gold-200 uppercase">ERP Suite</p>
          </div>
        </div>
        <div className="relative max-w-xl">
          <h1 className="text-[40px] leading-[1.08] font-extrabold tracking-[-0.03em]">Manage your company, branches and access from one place.</h1>
          <ul className="mt-9 grid gap-4 sm:grid-cols-2">
            {FEATURES.map(({ icon: Icon, title }) => (
              <li key={title} className="rounded-2xl bg-white/10 p-4 ring-1 ring-white/20 backdrop-blur">
                <Icon className="h-5 w-5 text-gold-200" />
                <p className="mt-2 text-[14px] font-bold">{title}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="flex items-center justify-center p-6">
        <div className="w-full max-w-[420px] rounded-3xl bg-surface p-8 shadow-panel">
          <div className="mb-7 flex items-center gap-3 lg:hidden">
            <span className="grid h-11 w-11 place-items-center rounded-[14px] bg-linear-to-br from-[#f58a4e] to-[#d9622a] text-lg font-black text-white">G</span>
            <p className="text-lg font-extrabold text-navy-900">Ganga ERP</p>
          </div>
          <h2 className="mb-5 text-[26px] font-extrabold tracking-[-0.03em] text-navy-900">Welcome to Ganga</h2>

          {DEV_LOGINS.length ? (
            <div className="mb-4 grid grid-cols-3 gap-1.5 rounded-[14px] bg-silver-100 p-1.5" role="tablist" aria-label="Sign in as">
              {DEV_LOGINS.map((a) => (
                <button key={a.email} type="button" role="tab" aria-selected={a.email === email} onClick={() => pick(a)} className={cn('rounded-[10px] px-1 py-2 text-[13px] font-bold transition-colors', a.email === email ? 'bg-surface text-[#c4531c] shadow-flat' : 'text-silver-600 hover:text-navy-900')}>
                  {a.role}
                </button>
              ))}
            </div>
          ) : null}

          <form onSubmit={(e) => void submit(e)} noValidate>
            <label htmlFor="sign-in-email" className="mb-1.5 block text-[13px] font-bold text-navy-900">Email</label>
            <div className="relative">
              <Mail className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-silver-500" />
              <Input id="sign-in-email" type="email" value={email} autoComplete="username" className="pl-10!" onChange={(e) => { setEmail(e.target.value); setError('') }} />
            </div>

            <label htmlFor="sign-in-password" className="mt-3 mb-1.5 block text-[13px] font-bold text-navy-900">Password</label>
            <div className="relative">
              <Lock className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-silver-500" />
              <Input id="sign-in-password" type={show ? 'text' : 'password'} value={password} autoComplete="current-password" className="pr-11! pl-10!" onChange={(e) => { setPassword(e.target.value); setError('') }} />
              <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? 'Hide password' : 'Show password'} className="absolute top-1/2 right-2 -translate-y-1/2 p-1.5 text-silver-500 hover:text-navy-900">
                {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>

            {error ? <p role="alert" className="mt-3 flex items-center gap-2 rounded-lg bg-rose-50 px-3 py-2 text-[13px] text-rose-700"><AlertCircle className="h-4 w-4 shrink-0" />{error}</p> : null}
            {info ? <p className="mt-3 text-xs font-medium text-emerald-700">{info}</p> : null}

            <Button type="submit" size="lg" loading={busy} disabled={!email || !password} iconRight={<ArrowRight className="h-4 w-4" />} className="mt-4 w-full">{busy ? 'Signing in…' : 'Sign in'}</Button>
            <button type="button" onClick={() => void forgot()} className="mt-3 w-full text-sm font-semibold text-sapphire-700 hover:underline">Forgot password?</button>
          </form>

          {current ? (
            <div className="mt-4 rounded-[14px] bg-silver-50 px-4 py-3 text-[13px] text-silver-700 ring-1 ring-silver-200">
              <p className="font-extrabold text-navy-900">{current.role}</p>
              <p className="mt-1.5">Email: <strong className="text-navy-900 select-all">{current.email}</strong></p>
              <p className="mt-1.5">Password: <strong className="text-navy-900 select-all">{current.password}</strong></p>
            </div>
          ) : null}
        </div>
      </section>
    </div>
  )
}
