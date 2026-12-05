import { useState } from 'react'
import type { FormEvent } from 'react'
import { messageOf, send } from '../api'
import { reportCategories } from '../reporting'
import type { ReportCategory } from '../reporting'
import { Failure } from './common'

export function ReportForm({ postId, onSent, onCancel }: {
  postId: number
  onSent: () => void
  onCancel: () => void
}) {
  const [category, setCategory] = useState<ReportCategory>('spam')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await send('/posts/' + postId + '/reports', 'POST', { category, note })
      onSent()
    } catch (failure) {
      setError(messageOf(failure))
      setBusy(false)
    }
  }

  return (
    <form className="fields report-form" onSubmit={submit}>
      <label>
        Report reason
        <select value={category} onChange={(event) => setCategory(event.target.value as ReportCategory)} disabled={busy}>
          {Object.entries(reportCategories).map(([id, label]) => <option value={id} key={id}>{label}</option>)}
        </select>
      </label>
      <label>
        Details for moderators (optional)
        <textarea rows={2} maxLength={240} value={note} onChange={(event) => setNote(event.target.value)} disabled={busy} />
      </label>
      <Failure error={error} />
      <div className="form-actions">
        <button className="button primary" disabled={busy}>{busy ? 'Sending…' : 'Send report'}</button>
        <button type="button" className="button secondary" onClick={onCancel} disabled={busy}>Cancel</button>
      </div>
    </form>
  )
}
