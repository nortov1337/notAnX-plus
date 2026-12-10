import { useState } from 'react'
import type { FormEvent } from 'react'
import { messageOf, send } from '../../api'
import { Failure } from '../../components/common'
import { useSession } from '../../session'
import type { Account, PrivacyChoice } from '../../types'

const options: { value: PrivacyChoice; label: string; hint: string }[] = [
  { value: 'everyone', label: 'Everyone', hint: 'Any member of notAnX+.' },
  {
    value: 'friends_of_friends',
    label: 'Friends of friends',
    hint: 'Your friends and people who share a friend with you.',
  },
  { value: 'nobody', label: 'Nobody', hint: 'No one. People you already talk to keep their history.' },
]

export function PrivacySettings({ account }: { account: Account }) {
  const { setAccount } = useSession()
  const [dmPrivacy, setDmPrivacy] = useState<PrivacyChoice>(account.dm_privacy)
  const [requestPrivacy, setRequestPrivacy] = useState<PrivacyChoice>(account.friend_request_privacy)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const changed = dmPrivacy !== account.dm_privacy || requestPrivacy !== account.friend_request_privacy

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy || !changed) return
    setBusy(true)
    setError('')
    setSaved(false)
    try {
      const updated = await send<Account>('/me/privacy', 'PATCH', {
        dm_privacy: dmPrivacy,
        friend_request_privacy: requestPrivacy,
      })
      setDmPrivacy(updated.dm_privacy)
      setRequestPrivacy(updated.friend_request_privacy)
      setAccount((current) => current?.id === updated.id ? {
        ...current,
        dm_privacy: updated.dm_privacy,
        friend_request_privacy: updated.friend_request_privacy,
      } : current)
      setSaved(true)
    } catch (failure) {
      setError(messageOf(failure))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="settings-card" aria-labelledby="privacy-heading">
      <div>
        <h2 id="privacy-heading">Privacy</h2>
        <p>Decide who can start a conversation with you and who can send you friend requests.</p>
      </div>
      <form className="settings-form fields" onSubmit={submit}>
        <label>Who can message me
          <select value={dmPrivacy} disabled={busy} onChange={(event) => {
            setDmPrivacy(event.target.value as PrivacyChoice)
            setSaved(false)
          }}>
            {options.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
          </select>
          <small>{options.find((option) => option.value === dmPrivacy)?.hint}</small>
        </label>
        <label>Who can send me friend requests
          <select value={requestPrivacy} disabled={busy} onChange={(event) => {
            setRequestPrivacy(event.target.value as PrivacyChoice)
            setSaved(false)
          }}>
            {options.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
          </select>
          <small>{options.find((option) => option.value === requestPrivacy)?.hint}</small>
        </label>
        <Failure error={error} />
        <div className="form-actions">
          <button className="button primary" disabled={busy || !changed}>
            {busy ? 'Saving…' : 'Save privacy settings'}
          </button>
          {saved && <span className="muted" role="status">Privacy settings saved.</span>}
        </div>
      </form>
    </section>
  )
}