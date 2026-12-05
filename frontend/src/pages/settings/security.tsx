import { Monitor, ShieldCheck } from 'lucide-react'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { useNavigate } from 'react-router'
import { messageOf, send } from '../../api'
import { Failure, Loading } from '../../components/common'
import { useResource } from '../../resources'
import { useSession } from '../../session'
import type { LoginSession } from '../../types'

const dateTime = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' })

const browserNames = [
  [/\bEdg(?:A|iOS)?\//, 'Edge'],
  [/\bOPR\//, 'Opera'],
  [/\b(?:Firefox|FxiOS)\//, 'Firefox'],
  [/\b(?:Chrome|CriOS)\//, 'Chrome'],
  [/\bSafari\//, 'Safari'],
] as const

function browserLabel(agent: string | null) {
  const name = browserNames.find(([pattern]) => pattern.test(agent ?? ''))?.[1] ?? 'Unknown browser'
  const platform = ['Android', 'iPhone', 'iPad', 'Windows', 'Macintosh', 'Linux'].find((name) => agent?.includes(name))
  return platform ? name + ' · ' + (platform === 'Macintosh' ? 'macOS' : platform) : name
}

export function SecuritySettings({ username }: { username: string }) {
  const { setAccount } = useSession()
  const navigate = useNavigate()
  const sessions = useResource<LoginSession[]>('/me/sessions')
  const [current, setCurrent] = useState('')
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [showPasswords, setShowPasswords] = useState(false)
  const [pending, setPending] = useState('')
  const [passwordError, setPasswordError] = useState('')
  const [passwordStatus, setPasswordStatus] = useState('')
  const [sessionError, setSessionError] = useState('')
  const [sessionStatus, setSessionStatus] = useState('')
  const [confirmOthers, setConfirmOthers] = useState(false)
  const [confirmAll, setConfirmAll] = useState(false)
  const busy = pending !== ''

  async function changePassword(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    if (confirmation !== password) {
      setPasswordError('The new passwords do not match.')
      return
    }

    setPasswordError('')
    setPending('password')
    try {
      await send('/me/password', 'PUT', { current_password: current, new_password: password })
      setCurrent('')
      setPassword('')
      setConfirmation('')
      setShowPasswords(false)
      setConfirmOthers(false)
      setConfirmAll(false)
      setSessionError('')
      setSessionStatus('')
      sessions.refresh()
      setPasswordStatus('Password changed. Other sessions were signed out.')
    } catch (failure) {
      setPasswordError(messageOf(failure))
    } finally {
      setPending('')
    }
  }

  async function revoke(sessionId?: string) {
    if (busy) return
    setPending(sessionId ?? 'others')
    setSessionError('')
    setSessionStatus('')
    try {
      await send('/me/sessions' + (sessionId ? '/' + sessionId : ''), 'DELETE')
      sessions.update((rows) => rows.filter((row) => sessionId ? row.id !== sessionId : row.current))
      setConfirmOthers(false)
      setSessionStatus(sessionId ? 'Session signed out.' : 'Other sessions signed out.')
    } catch (failure) {
      setSessionError(messageOf(failure))
      sessions.refresh()
    } finally {
      setPending('')
    }
  }

  async function revokeAll() {
    if (busy) return
    setPending('all')
    setSessionError('')
    setSessionStatus('')
    try {
      await send('/me/sessions/all', 'DELETE')
      setAccount(null)
      navigate('/login', { replace: true })
    } catch (failure) {
      setSessionError(messageOf(failure))
    } finally {
      setPending('')
    }
  }

  const inputType = showPasswords ? 'text' : 'password'

  return (
    <>
      <section className="settings-card" aria-labelledby="password-heading">
        <div>
          <h2 id="password-heading">Change password</h2>
          <p>Changing your password signs out all other browsers and devices.</p>
        </div>
        <form className="settings-form fields" onSubmit={changePassword}>
          <input type="hidden" name="username" autoComplete="username" value={username} />
          <label>Current password
            <input required name="current-password" type={inputType} autoComplete="current-password" maxLength={128}
              spellCheck={false} autoCapitalize="none" value={current} disabled={busy} onChange={(event) => {
                setCurrent(event.target.value)
                setPasswordStatus('')
              }} />
          </label>
          <label>New password
            <input required name="new-password" type={inputType} autoComplete="new-password" minLength={10} maxLength={128}
              spellCheck={false} autoCapitalize="none" value={password} disabled={busy} onChange={(event) => {
                setPassword(event.target.value)
                setPasswordStatus('')
              }} />
            <small>Use at least 10 characters.</small>
          </label>
          <label>Confirm new password
            <input required name="confirm-password" type={inputType} autoComplete="new-password" minLength={10} maxLength={128}
              spellCheck={false} autoCapitalize="none" value={confirmation} disabled={busy} onChange={(event) => {
                setConfirmation(event.target.value)
                setPasswordStatus('')
              }} />
          </label>
          <label className="settings-checkbox">
            <input type="checkbox" checked={showPasswords} onChange={(event) => setShowPasswords(event.target.checked)} />
            Show passwords
          </label>
          <Failure error={passwordError} />
          <div className="form-actions">
            <button className="button primary" disabled={busy || !current || !password || !confirmation}>
              {pending === 'password' ? 'Updating…' : 'Change password'}
            </button>
            {passwordStatus && <span className="muted" role="status">{passwordStatus}</span>}
          </div>
        </form>
      </section>
      <section className="settings-card settings-sessions" aria-labelledby="sessions-heading" aria-busy={sessions.loading}>
        <div className="header-inline">
          <div>
            <h2 id="sessions-heading">Active sessions</h2>
            <p>Review where your account is signed in.</p>
          </div>
          <button type="button" className="button secondary" disabled={busy || sessions.loading} onClick={sessions.refresh}>
            Refresh
          </button>
        </div>
        {sessions.loading && !sessions.data && <Loading />}
        <Failure error={sessions.error} retry={sessions.refresh} />
        <Failure error={sessionError} />
        {sessions.data && (
          <ul className="settings-session-list">
            {[...sessions.data].sort((a, b) => Number(b.current) - Number(a.current)).map((row) => {
              const label = browserLabel(row.user_agent)
              return (
                <li key={row.id}>
                  {row.current ? <ShieldCheck size={21} aria-hidden="true" /> : <Monitor size={21} aria-hidden="true" />}
                  <div className="settings-session-copy">
                    <strong>{row.current ? 'This session' : label}</strong>
                    {row.current && <span>{label}</span>}
                    <span>Signed in {dateTime.format(new Date(row.created_at))}</span>
                    <span>Expires {dateTime.format(new Date(row.expires_at))}</span>
                  </div>
                  {!row.current && (
                    <button type="button" className="button secondary" disabled={busy || sessions.loading}
                      aria-label={'Sign out ' + label + ' session from ' + dateTime.format(new Date(row.created_at))}
                      onClick={() => void revoke(row.id)}>
                      {pending === row.id ? 'Signing out…' : 'Sign out'}
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
        )}
        {!confirmAll && sessions.data?.some((row) => !row.current) && (
          <div className="form-actions">
            {confirmOthers ? (
              <>
                <span>Sign out every session except this one?</span>
                <button type="button" className="button danger" disabled={busy || sessions.loading} onClick={() => void revoke()}>
                  {pending === 'others' ? 'Signing out…' : 'Confirm sign out'}
                </button>
                <button type="button" className="button secondary" disabled={busy} onClick={() => setConfirmOthers(false)}>Cancel</button>
              </>
            ) : (
              <button type="button" className="button secondary danger-outline" disabled={busy || sessions.loading}
                onClick={() => setConfirmOthers(true)}>Sign out all other sessions</button>
            )}
          </div>
        )}
        {sessions.data?.length ? (
          <div className="form-actions">
            {confirmAll ? (
              <>
                <span>Sign out on every device, including this one?</span>
                <button type="button" className="button danger" disabled={busy || sessions.loading}
                  onClick={() => void revokeAll()}>{pending === 'all' ? 'Signing out…' : 'Confirm sign out'}</button>
                <button type="button" className="button secondary" disabled={busy} onClick={() => setConfirmAll(false)}>
                  Cancel
                </button>
              </>
            ) : (
              <button type="button" className="button secondary danger-outline" disabled={busy || sessions.loading}
                onClick={() => { setConfirmOthers(false); setConfirmAll(true) }}>Sign out all sessions</button>
            )}
          </div>
        ) : null}
        {sessionStatus && <p role="status">{sessionStatus}</p>}
      </section>
    </>
  )
}
