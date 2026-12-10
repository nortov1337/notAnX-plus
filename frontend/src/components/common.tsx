import { Crown, LoaderCircle, Search } from 'lucide-react'
import type { FormEvent, ReactNode } from 'react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import type { User } from '../types'

export function Avatar({ user, size = 42 }: { user: Pick<User, 'id' | 'display_name' | 'avatar_url'>; size?: number }) {
  const initials = user.display_name.trim().split(/\s+/).slice(0, 2).map((word) => Array.from(word)[0]).join('')
  return (
    <span aria-hidden="true" className={'avatar avatar-' + (user.id % 6)} style={{ width: size, height: size }}>
      {user.avatar_url
        ? <img src={user.avatar_url} alt="" />
        : initials.toLocaleUpperCase('en')}
    </span>
  )
}

export function Badges({ user }: { user: User }) {
  if (user.roles.length === 0) return null
  return (
    <div className="badges">
      {user.roles.map((role) => (
        <span className={role.is_owner ? 'badge owner-badge' : 'badge'} key={role.id}>
          {role.is_owner ? <Crown size={13} /> : <i style={{ backgroundColor: role.color }} />}{role.name}
        </span>
      ))}
    </div>
  )
}

export function UserRow({ user }: { user: User }) {
  return (
    <Link className="user-row" to={'/u/' + user.username}>
      <Avatar user={user} />
      <span className="user-copy">
        <strong>{user.display_name}</strong>
        <span className="muted">@{user.username}</span>
      </span>
    </Link>
  )
}

export function SearchForm({ initial = '', label = 'Username', placeholder = 'Search by @username', maxLength = 25, onSearch }: {
  initial?: string
  label?: string
  placeholder?: string
  maxLength?: number
  onSearch: (value: string) => void
}) {
  const [value, setValue] = useState(initial)
  useEffect(() => setValue(initial), [initial])
  function submit(event: FormEvent) {
    event.preventDefault()
    onSearch(value.trim())
  }
  return (
    <form className="search" role="search" onSubmit={submit}>
      <input type="search" aria-label={label} placeholder={placeholder} value={value} maxLength={maxLength} onChange={(event) => setValue(event.target.value)} />
      <button type="submit" className="icon-button" aria-label="Search"><Search size={18} /></button>
    </form>
  )
}

export function Failure({ error, retry }: { error?: string; retry?: () => void }) {
  if (!error) return null
  return (
    <div className="failure" role="alert">
      <span>{error}</span>
      {retry && <button className="text-button" onClick={retry}>Try again</button>}
    </div>
  )
}

export function Loading() {
  return <div role="status" className="loading"><LoaderCircle size={19} /> Loading…</div>
}

export function Empty({ icon, title, children }: { icon: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty-icon" aria-hidden="true">{icon}</div>
      <h2>{title}</h2>
      {children && <div className="muted">{children}</div>}
    </div>
  )
}

export function LoadMore({ busy, error, load }: { busy: boolean; error?: string; load: () => void }) {
  return (
    <div className="load-more">
      <Failure error={error} />
      <button className="button secondary" disabled={busy} onClick={load}>{busy ? 'Loading…' : 'Load more'}</button>
    </div>
  )
}

const dateFormat = new Intl.DateTimeFormat('en', { dateStyle: 'medium' })
const relativeFormat = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })

export function displayDate(iso: string) {
  return dateFormat.format(new Date(iso))
}

export function relativeDate(iso: string) {
  const minutes = Math.floor((Date.now() - new Date(iso).getTime()) / 60_000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return relativeFormat.format(-minutes, 'minute')
  if (minutes < 1440) return relativeFormat.format(-Math.floor(minutes / 60), 'hour')
  return displayDate(iso)
}
