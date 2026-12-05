import { Download, Monitor, Moon, Sun } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { useNavigate } from 'react-router'
import { api, messageOf, send } from '../../api'
import { displayDate, Failure } from '../../components/common'
import { readTheme, saveTheme } from '../../preferences'
import { useSession } from '../../session'
import type { Account } from '../../types'

const themes = [
  { value: 'dark', label: 'Dark', icon: Moon },
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'system', label: 'System', icon: Monitor },
] as const

export function AppearanceSettings() {
  const [theme, setTheme] = useState(readTheme)

  useEffect(() => {
    function syncTheme() { setTheme(readTheme()) }
    window.addEventListener('storage', syncTheme)
    return () => window.removeEventListener('storage', syncTheme)
  }, [])

  return (
    <section className="settings-card" aria-labelledby="appearance-heading">
      <div>
        <h2 id="appearance-heading">Appearance</h2>
        <p>Your theme is saved in this browser.</p>
      </div>
      <fieldset className="settings-themes">
        <legend>Color theme</legend>
        {themes.map(({ value, label, icon: Icon }) => (
          <label key={value}>
            <input type="radio" name="theme" value={value} checked={theme === value} onChange={() => {
              saveTheme(value)
              setTheme(value)
            }} />
            <Icon size={20} aria-hidden="true" />{label}
          </label>
        ))}
      </fieldset>
    </section>
  )
}

export function DataSettings({ account }: { account: Account }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function download() {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const data = await api<unknown>('/me/export')
      const file = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(file)
      const link = document.createElement('a')
      link.href = url
      link.download = 'notanx-account.json'
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (failure) {
      setError(messageOf(failure))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <section className="settings-card" aria-labelledby="data-heading">
        <div>
          <h2 id="data-heading">Your data</h2>
          <p>Download your profile, previous usernames, published posts and replies, and IDs of posts you liked.</p>
        </div>
        <dl className="settings-details">
          <dt>Username</dt><dd>@{account.username}</dd>
          <dt>Member since</dt><dd>{displayDate(account.created_at)}</dd>
        </dl>
        <Failure error={error} />
        <div className="form-actions">
          <button type="button" className="button primary" disabled={busy} onClick={() => void download()}>
            <Download size={17} aria-hidden="true" />{busy ? 'Preparing…' : 'Download JSON'}
          </button>
        </div>
      </section>
      <DeleteAccount username={account.username} />
    </>
  )
}

function DeleteAccount({ username }: { username: string }) {
  const { setAccount } = useSession()
  const navigate = useNavigate()
  const [confirming, setConfirming] = useState(false)
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function remove(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await send('/me', 'DELETE', { current_password: password })
      setAccount(null)
      navigate('/', { replace: true })
    } catch (failure) {
      setError(messageOf(failure))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="settings-card" aria-labelledby="delete-account-heading">
      <div>
        <h2 id="delete-account-heading">Delete account</h2>
        <p>Permanently delete your profile, posts, replies, and likes, and sign out on every device.</p>
      </div>
      {confirming ? (
        <form className="settings-form fields" onSubmit={remove}>
          <input type="hidden" name="username" autoComplete="username" value={username} />
          <label>Current password
            <input required autoFocus name="current-password" type="password" autoComplete="current-password"
              maxLength={128} value={password} disabled={busy} onChange={(event) => setPassword(event.target.value)} />
          </label>
          <Failure error={error} />
          <div className="form-actions">
            <button className="button danger" disabled={busy || !password}>
              {busy ? 'Deleting…' : 'Permanently delete account'}
            </button>
            <button type="button" className="button secondary" disabled={busy} onClick={() => {
              setConfirming(false)
              setPassword('')
              setError('')
            }}>Cancel</button>
          </div>
        </form>
      ) : (
        <div className="form-actions">
          <button type="button" className="button secondary danger-outline" onClick={() => setConfirming(true)}>
            Delete account
          </button>
        </div>
      )}
    </section>
  )
}
