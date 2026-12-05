import { useState } from 'react'
import type { FormEvent } from 'react'
import { Navigate } from 'react-router'
import { messageOf, send } from '../api'
import { Failure, Loading } from '../components/common'
import { useSession } from '../session'
import type { Account } from '../types'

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
      setAccount(updated)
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
      </label>
      <Failure error={error} />
      <div className="form-actions">
        <button className="button primary" disabled={busy || !changed || !name.trim()}>{busy ? 'Saving…' : 'Save changes'}</button>
        {saved && <span className="muted" role="status">Changes saved.</span>}
      </div>
    </form>
  )
}

export function SettingsPage() {
  const { account, loading } = useSession()
  if (loading) return <Loading />
  if (!account) return <Navigate to="/login" state={{ from: '/settings' }} replace />

  return (
    <>
      <header className="page-header"><h1>Settings</h1></header>
      <div className="page-section"><SettingsForm account={account} /></div>
    </>
  )
}
