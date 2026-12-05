import { ClipboardList, RefreshCw } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { Empty, Failure, Loading, LoadMore, SearchForm } from '../../components/common'
import { usePage } from '../../resources'

const actions = {
  role_created: 'Role created',
  role_edited: 'Role edited',
  role_deleted: 'Role deleted',
  roles_reordered: 'Roles reordered',
  member_roles_changed: 'Member roles changed',
  post_removed: 'Content moderated',
  report_dismissed: 'Report dismissed',
}
type Action = keyof typeof actions

interface AuditEvent {
  id: number
  actor: string
  action: Action
  target: string
  detail: string
  created_at: string
}

const timeFormat = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' })

export function AuditPage() {
  const [actor, setActor] = useState('')
  const [action, setAction] = useState<Action | ''>('')
  const query = new URLSearchParams()
  if (actor) query.set('actor', actor)
  if (action) query.set('action', action)
  const events = usePage<AuditEvent>('/admin/audit' + (query.size ? '?' + query : ''))

  return (
    <section className="admin-content">
      <div className="admin-heading">
        <div><h2>Audit log</h2><p className="muted">Review changes to roles, members, and moderated content.</p></div>
        <div className="admin-controls">
          <SearchForm label="Actor username" placeholder="Search by actor" onSearch={setActor} />
          <select className="admin-select" aria-label="Action type" value={action}
            onChange={(event) => setAction(event.target.value as Action | '')}>
            <option value="">All actions</option>
            {Object.entries(actions).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
          </select>
          <button className="button secondary" onClick={events.refresh} disabled={events.loading}>
            <RefreshCw size={16} /> Refresh
          </button>
        </div>
      </div>
      <Failure error={events.error} retry={events.refresh} />
      {events.loading && !events.data && <Loading />}
      {events.data?.items.length === 0 && <Empty icon={<ClipboardList size={26} />} title="No audit events found" />}
      {!!events.data?.items.length && (
        <ol className="admin-panel audit-list">
          {events.data.items.map((event) => (
            <li key={event.id}>
              <div>
                <strong>{actions[event.action]}</strong>
                <div className="audit-meta muted">
                  <Link to={'/u/' + event.actor}>@{event.actor}</Link>
                  <time dateTime={event.created_at}>{timeFormat.format(new Date(event.created_at))}</time>
                </div>
              </div>
              <div>
                <span>{event.target}</span>
                {event.detail && <p className="muted">{event.detail}</p>}
              </div>
            </li>
          ))}
        </ol>
      )}
      {events.data?.next_cursor != null && <LoadMore busy={events.loadingMore} error={events.moreError} load={events.loadMore} />}
    </section>
  )
}
