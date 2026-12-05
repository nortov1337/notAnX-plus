import { Flag, RefreshCw } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { messageOf, send } from '../../api'
import { displayDate, Empty, Failure, Loading, LoadMore } from '../../components/common'
import { reportCategories } from '../../reporting'
import type { ReportCategory } from '../../reporting'
import { usePage } from '../../resources'

const statuses = {
  open: 'Open',
  dismissed: 'Dismissed',
  removed: 'Content removed',
}

type Status = keyof typeof statuses
type Decision = 'dismiss' | 'remove'

interface Report {
  id: number
  post_id: number
  author: string
  reporter: string
  post_text: string | null
  is_reply: boolean
  category: ReportCategory
  note: string
  status: Status
  created_at: string
  resolved_at: string | null
  can_dismiss: boolean
  can_remove: boolean
}

function ReportCard({ report, onDecision }: { report: Report; onDecision: (decision: Decision) => void }) {
  const [confirm, setConfirm] = useState<Decision>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function resolve(action: Decision) {
    setBusy(true)
    setError('')
    try {
      await send('/admin/reports/' + report.id, 'PATCH', { action })
      setConfirm(undefined)
      onDecision(action)
    } catch (failure) {
      setError(messageOf(failure))
    } finally {
      setBusy(false)
    }
  }

  return (
    <article className="admin-panel report-card">
      <div className="admin-panel-heading">
        <div>
          <h3>{reportCategories[report.category]}</h3>
          <p className="muted">
            Report #{report.id} · Sent by <Link to={'/u/' + report.reporter}>@{report.reporter}</Link>
            {' · '}<time dateTime={report.created_at}>{displayDate(report.created_at)}</time>
          </p>
        </div>
        <span className={'report-status ' + report.status}>{statuses[report.status]}</span>
      </div>
      <div className="reported-content">
        <Link className="text-button" to={'/posts/' + report.post_id}>{report.is_reply ? 'Reply' : 'Post'} #{report.post_id}</Link>
        <span className="muted"> by <Link to={'/u/' + report.author}>@{report.author}</Link></span>
        <p>{report.post_text ?? 'This content was deleted.'}</p>
      </div>
      {report.note && <p className="report-note"><span className="muted">Reporter’s note</span>{report.note}</p>}
      {report.resolved_at && <p className="muted">Closed on <time dateTime={report.resolved_at}>{displayDate(report.resolved_at)}</time></p>}
      {report.status === 'open' && !report.can_dismiss && !report.can_remove && (
        <p className="muted">A moderator with authority over this account must review this report.</p>
      )}
      {!confirm && (report.can_dismiss || report.can_remove) && (
        <div className="form-actions">
          {report.can_dismiss && <button className="button secondary" onClick={() => setConfirm('dismiss')}>Dismiss</button>}
          {report.can_remove && <button className="button danger-outline" onClick={() => setConfirm('remove')}>Remove content</button>}
        </div>
      )}
      {confirm && (
        <div className="confirmation">
          <span>{confirm === 'remove' ? 'Remove this content and close all open reports for it?' : 'Dismiss this report?'}</span>
          <button className={confirm === 'remove' ? 'button danger' : 'button secondary'} disabled={busy}
            onClick={() => resolve(confirm)}>{busy ? 'Saving…' : 'Confirm'}</button>
          <button className="text-button" disabled={busy} onClick={() => { setConfirm(undefined); setError('') }}>Cancel</button>
        </div>
      )}
      <Failure error={error} />
    </article>
  )
}

export function ReportsPage() {
  const [status, setStatus] = useState<Status | 'all'>('open')
  const [notice, setNotice] = useState('')
  const reports = usePage<Report>('/admin/reports' + (status === 'all' ? '' : '?status=' + status))

  return (
    <section className="admin-content">
      <div className="admin-heading">
        <div><h2>Reports</h2><p className="muted">Review posts and replies flagged by community members.</p></div>
        <div className="admin-controls">
          <select className="admin-select" aria-label="Report status" value={status}
            onChange={(event) => { setStatus(event.target.value as Status | 'all'); setNotice('') }}>
            <option value="all">All statuses</option>
            {Object.entries(statuses).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
          </select>
          <button className="button secondary" onClick={reports.refresh} disabled={reports.loading}>
            <RefreshCw size={16} /> Refresh
          </button>
        </div>
      </div>
      {notice && <p className="admin-notice" role="status">{notice}</p>}
      <Failure error={reports.error} retry={reports.refresh} />
      {reports.loading && !reports.data && <Loading />}
      {reports.data?.items.length === 0 && <Empty icon={<Flag size={26} />} title={status === 'open' ? 'No open reports' : 'No matching reports'} />}
      <div className="admin-stack">
        {reports.data?.items.map((report) => (
          <ReportCard key={report.id} report={report} onDecision={(decision) => {
            setNotice(decision === 'remove' ? 'Content removed and open reports closed.' : 'Report dismissed.')
            reports.refresh()
          }} />
        ))}
      </div>
      {reports.data?.next_cursor != null && <LoadMore busy={reports.loadingMore} error={reports.moreError} load={reports.loadMore} />}
    </section>
  )
}
