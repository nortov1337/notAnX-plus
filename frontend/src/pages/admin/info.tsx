import { Info, RefreshCw } from 'lucide-react'
import { Fragment, useState } from 'react'
import { Link } from 'react-router'
import { Empty, Failure, Loading, LoadMore, SearchForm } from '../../components/common'
import { usePage } from '../../resources'

interface Activity {
  first_seen: string
  last_seen: string
  requests: number
}

interface VisitorAccount extends Activity {
  username: string
  display_name: string
  sign_ins: number
}

interface Visitor extends Activity {
  id: number
  address: string
  ip_version: number
  globally_routable: boolean
  guest_requests: number
  last_request: Record<string, string>
  accounts: VisitorAccount[]
}

const dateTime = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' })
const formatTime = (value: string) => dateTime.format(new Date(value))

export function InfoPage() {
  const [query, setQuery] = useState('')
  const visitors = usePage<Visitor>('/admin/info?' + new URLSearchParams({ q: query }))

  return (
    <section className="admin-content">
      <div className="admin-heading">
        <div>
          <h2>Info</h2>
          <p className="muted">Visitor IPs and the accounts used from each address. An IP can be shared.</p>
        </div>
        <div className="admin-controls">
          <SearchForm label="IP address" placeholder="Search IP addresses" maxLength={45} onSearch={setQuery} />
          <button type="button" className="button secondary" onClick={visitors.refresh} disabled={visitors.loading}>
            <RefreshCw size={16} aria-hidden="true" /> Refresh
          </button>
        </div>
      </div>
      <Failure error={visitors.error} retry={visitors.refresh} />
      {visitors.loading && !visitors.data && <Loading />}
      {visitors.data?.items.length === 0 && <Empty icon={<Info size={26} />} title="No IP addresses found" />}
      <div className="admin-stack">
        {visitors.data?.items.map((visitor) => <VisitorDetails key={visitor.id} visitor={visitor} />)}
      </div>
      {visitors.data?.next_cursor != null && (
        <LoadMore busy={visitors.loadingMore} error={visitors.moreError} load={visitors.loadMore} />
      )}
    </section>
  )
}

function VisitorDetails({ visitor }: { visitor: Visitor }) {
  const likely = visitor.accounts[0]
  return (
    <details className="admin-panel visitor-details">
      <summary>
        <strong>{visitor.address}</strong>
        <span className="muted">
          {likely ? 'Likely account @' + likely.username : 'No linked account'} · {visitor.requests} requests
        </span>
      </summary>
      <dl className="visitor-fields">
        <dt>Network</dt><dd>IPv{visitor.ip_version} · {visitor.globally_routable ? 'Public' : 'Non-public'}</dd>
        <dt>First seen</dt><dd>{formatTime(visitor.first_seen)}</dd>
        <dt>Last seen</dt><dd>{formatTime(visitor.last_seen)}</dd>
        <dt>Requests without an active session</dt><dd>{visitor.guest_requests}</dd>
      </dl>
      <h3>Observed accounts</h3>
      {visitor.accounts.length ? (
        <ul className="visitor-accounts">
          {visitor.accounts.map((account) => (
            <li key={account.username}>
              <Link className="text-button" to={'/u/' + account.username}>@{account.username}</Link>{' '}
              <span>{account.display_name}</span>
              <p className="muted">{account.requests} authenticated requests · {account.sign_ins} sign-ins</p>
              <p className="muted">{formatTime(account.first_seen)} – {formatTime(account.last_seen)}</p>
            </li>
          ))}
        </ul>
      ) : <p className="muted">No account activity recorded.</p>}
      <h3>Latest request</h3>
      <dl className="visitor-fields">
        {Object.entries(visitor.last_request).map(([field, value]) => (
          <Fragment key={field}><dt>{field}</dt><dd>{value || '—'}</dd></Fragment>
        ))}
      </dl>
    </details>
  )
}
