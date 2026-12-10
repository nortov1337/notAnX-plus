import { Search } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { api } from '../api'
import type { Page, PostSummary, User } from '../types'
import { Avatar, relativeDate } from './common'

const MIN_QUERY = 2
const RESULT_LIMIT = 4

interface Results {
  query: string
  users: User[]
  posts: PostSummary[]
}

export function SearchBox() {
  const [value, setValue] = useState('')
  const [open, setOpen] = useState(false)
  const [results, setResults] = useState<Results>()
  const [failed, setFailed] = useState(false)
  const container = useRef<HTMLDivElement>(null)
  const query = value.trim()

  useEffect(() => {
    if (query.length < MIN_QUERY) return
    const controller = new AbortController()
    const suffix = '?q=' + encodeURIComponent(query) + '&limit=' + RESULT_LIMIT
    setFailed(false)
    // debounce typing so every keystroke does not hit the API
    const timer = setTimeout(() => {
      Promise.all([
        api<Page<User>>('/users' + suffix, { signal: controller.signal }),
        api<Page<PostSummary>>('/posts' + suffix, { signal: controller.signal }),
      ]).then(
        ([users, posts]) => {
          if (controller.signal.aborted) return
          setFailed(false)
          setResults({ query, users: users.items, posts: posts.items })
        },
        () => {
          if (!controller.signal.aborted) setFailed(true)
        },
      )
    }, 250)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [query])

  useEffect(() => {
    if (!open) return
    function dismiss(event: PointerEvent) {
      if (event.target instanceof Node && !container.current?.contains(event.target)) setOpen(false)
    }
    document.addEventListener('pointerdown', dismiss)
    return () => document.removeEventListener('pointerdown', dismiss)
  }, [open])

  const current = results?.query === query ? results : undefined
  const empty = current !== undefined && current.users.length === 0 && current.posts.length === 0

  function select() {
    setOpen(false)
    setValue('')
  }

  return (
    <div className="search-box" ref={container}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault()
          setOpen(false)
        }
      }}
    >
      <form className="search" role="search" onSubmit={(event) => {
        event.preventDefault()
        if (query.length >= MIN_QUERY) setOpen(true)
      }}>
        <input type="search" aria-label="Search" placeholder="Search"
          maxLength={280} value={value}
          onChange={(event) => {
            setValue(event.target.value)
            setOpen(true)
          }}
          onFocus={() => setOpen(true)} />
        <button type="submit" className="icon-button" aria-label="Search"><Search size={18} /></button>
      </form>
      {open && query.length >= MIN_QUERY && (
        <div className="search-results">
          {failed && <p className="search-note" role="alert">Search is unavailable right now.</p>}
          {!failed && !current && <p className="search-note">Searching…</p>}
          {empty && <p className="search-note">No results for “{query}”.</p>}
          {current && current.users.length > 0 && (
            <>
              <h2>People</h2>
              {current.users.map((user) => (
                <Link key={user.id} to={'/u/' + user.username} onClick={select}>
                  <Avatar user={user} size={34} />
                  <span className="user-copy">
                    <strong>{user.display_name}</strong>
                    <span className="muted">@{user.username}</span>
                  </span>
                </Link>
              ))}
            </>
          )}
          {current && current.posts.length > 0 && (
            <>
              <h2>Posts</h2>
              {current.posts.map((post) => (
                <Link className="search-post" key={post.id} to={'/posts/' + post.id} onClick={select}>
                  <Avatar user={post.author} size={34} />
                  <span className="search-post-copy">
                    <span className="post-heading">
                      <strong className="post-author">{post.author.display_name}</strong>
                      <span className="post-handle muted">@{post.author.username}</span>
                      <span className="post-date muted">{relativeDate(post.created_at)}</span>
                    </span>
                    <span className="post-text">{post.text}</span>
                  </span>
                </Link>
              ))}
            </>
          )}
        </div>
      )}
    </div>
  )
}
