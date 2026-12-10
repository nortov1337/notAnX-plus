import { Database, EyeOff, LockKeyhole, Palette, UserRound } from 'lucide-react'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router'
import { messageOf, send } from '../api'
import { Failure, Loading } from '../components/common'
import { AvatarPicker, BannerPicker } from '../components/profile-image'
import { useSession } from '../session'
import type { Account } from '../types'
import { AppearanceSettings, DataSettings } from './settings/preferences'
import { PrivacySettings } from './settings/privacy'
import { SecuritySettings } from './settings/security'

function SettingsForm({ account }: { account: Account }) {
  const { setAccount } = useSession()
  const [name, setName] = useState(account.display_name)
  const [bio, setBio] = useState(account.bio)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const changed = name.trim() !== account.display_name || bio.trim() !== account.bio

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy || !changed || !name.trim()) return
    setBusy(true)
    setError('')
    setSaved(false)
    try {
      const updated = await send<Account>('/me', 'PATCH', { display_name: name.trim(), bio: bio.trim() })
      setName(updated.display_name)
      setBio(updated.bio)
      setAccount((current) => current?.id === updated.id
        ? { ...current, display_name: updated.display_name, bio: updated.bio }
        : current)
      setSaved(true)
    } catch (failure) {
      setError(messageOf(failure))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="settings-form fields" onSubmit={submit}>
      <label>Display name
        <input required autoComplete="nickname" maxLength={48} value={name} disabled={busy} onChange={(event) => {
          setSaved(false)
          setName(event.target.value)
        }} />
      </label>
      <label>Bio
        <textarea rows={4} maxLength={160} value={bio} disabled={busy} onChange={(event) => {
          setSaved(false)
          setBio(event.target.value)
        }} />
        <small>{bio.length}/160</small>
      </label>
      <Failure error={error} />
      <div className="form-actions">
        <button className="button primary" disabled={busy || !changed || !name.trim()}>{busy ? 'Saving…' : 'Save changes'}</button>
        {saved && <span className="muted" role="status">Changes saved.</span>}
      </div>
    </form>
  )
}

function UsernameForm({ account }: { account: Account }) {
  const { setAccount } = useSession()
  const [username, setUsername] = useState(account.username)
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const changed = username.trim().toLowerCase() !== account.username

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy || !changed || !password) return
    setBusy(true)
    setSaved(false)
    setError('')
    try {
      const updated = await send<Account>('/me/username', 'PATCH', { username, current_password: password })
      setAccount((current) => current?.id === updated.id ? { ...current, username: updated.username } : current)
      setUsername(updated.username)
      setPassword('')
      setSaved(true)
    } catch (failure) {
      setError(messageOf(failure))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="settings-card" aria-labelledby="username-heading">
      <div>
        <h2 id="username-heading">Username</h2>
        <p>Use your new username to sign in. Existing profile links will still work.</p>
      </div>
      <form className="settings-form fields" onSubmit={submit}>
        <label>New username
          <input required autoComplete="off" autoCapitalize="none" spellCheck={false}
            pattern="[A-Za-z0-9_]{3,24}" maxLength={24} value={username} disabled={busy}
            onChange={(event) => {
              setUsername(event.target.value)
              setSaved(false)
            }} />
          <small>3–24 letters, numbers or underscores.</small>
        </label>
        <label>Current password
          <input required type="password" autoComplete="current-password" maxLength={128}
            value={password} disabled={busy} onChange={(event) => {
              setPassword(event.target.value)
              setSaved(false)
            }} />
        </label>
        <Failure error={error} />
        <div className="form-actions">
          <button className="button primary" disabled={busy || !changed || !password}>
            {busy ? 'Saving…' : 'Change username'}
          </button>
          {saved && <span className="muted" role="status">Username updated.</span>}
        </div>
      </form>
    </section>
  )
}

const sections = [
  { id: 'profile', label: 'Profile', icon: UserRound },
  { id: 'security', label: 'Security', icon: LockKeyhole },
  { id: 'privacy', label: 'Privacy', icon: EyeOff },
  { id: 'appearance', label: 'Appearance', icon: Palette },
  { id: 'data', label: 'Your data', icon: Database },
] as const

export function SettingsPage() {
  const { account, loading } = useSession()
  const [query] = useSearchParams()
  const section = sections.find(({ id }) => id === query.get('section'))?.id ?? 'profile'
  if (loading) return <Loading />
  if (!account) return <Navigate to="/login" state={{ from: '/settings' + (section === 'profile' ? '' : '?section=' + section) }} replace />

  return (
    <>
      <header className="page-header"><h1>Account settings</h1></header>
      <div className="settings-layout">
        <nav className="settings-nav" aria-label="Account settings">
          {sections.map(({ id, label, icon: Icon }) => (
            <Link key={id} to={id === 'profile' ? '/settings' : '/settings?section=' + id}
              aria-current={section === id ? 'page' : undefined}>
              <Icon size={18} aria-hidden="true" />{label}
            </Link>
          ))}
        </nav>
        <div className="settings-content">
          {section === 'profile' && (
            <>
              <section className="settings-card" aria-labelledby="profile-heading">
                <div>
                  <h2 id="profile-heading">Public profile</h2>
                  <p>Click your avatar to upload a new one. The banner is shown at the top of your profile.</p>
                </div>
                <BannerPicker user={account} className="profile-cover settings-banner" />
                <div className="settings-profile">
                  <AvatarPicker user={account} size={52} />
                  <div className="user-copy">
                    <strong>{account.display_name}</strong>
                    <Link className="text-button" to={'/u/' + account.username}>@{account.username}</Link>
                  </div>
                </div>
                <SettingsForm account={account} />
              </section>
              <UsernameForm account={account} />
            </>
          )}
          {section === 'security' && <SecuritySettings username={account.username} />}
          {section === 'privacy' && <PrivacySettings account={account} />}
          {section === 'appearance' && <AppearanceSettings />}
          {section === 'data' && <DataSettings account={account} />}
        </div>
      </div>
    </>
  )
}
