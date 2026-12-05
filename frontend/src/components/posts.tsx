import { Feather, Flag, Heart, MessageCircle, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { Link, useLocation } from 'react-router'
import { messageOf, send } from '../api'
import type { usePage } from '../resources'
import { useSession } from '../session'
import type { Post } from '../types'
import { Avatar, displayDate, Failure, Loading, LoadMore, relativeDate } from './common'
import { ReportForm } from './report-form'

const POST_LIMIT = 280

export function Composer({ onPost, parentId, focus = false }: {
  onPost: (post: Post) => void
  parentId?: number
  focus?: boolean
}) {
  const { account, loading } = useSession()
  const location = useLocation()
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const field = useRef<HTMLTextAreaElement>(null)
  const isReply = parentId !== undefined
  const length = Array.from(text).length

  useEffect(() => {
    if (focus) field.current?.focus()
  }, [focus, account])

  if (loading) return null
  if (!account) {
    return (
      <div className="guest-composer">
        <span className="guest-icon"><Feather size={21} /></span>
        <div>
          <strong>{isReply ? 'Join the conversation' : 'Have something to share?'}</strong>
          <p className="muted">{isReply ? 'Sign in to reply.' : 'Sign in to write a post.'}</p>
        </div>
        <Link className="button secondary" to="/login" state={{ from: location.pathname }}>Sign in</Link>
      </div>
    )
  }
  if (!account.permissions.includes(isReply ? 'reply' : 'publish')) return null

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy || !text.trim() || length > POST_LIMIT) return
    setBusy(true)
    setError('')
    try {
      const post = await send<Post>('/posts', 'POST', { text, parent_id: parentId })
      setText('')
      onPost(post)
    } catch (failure) {
      setError(messageOf(failure))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="composer" onSubmit={submit}>
      <Avatar user={account} />
      <div className="composer-body">
        <textarea
          ref={field}
          id="composer-text"
          aria-label={isReply ? 'Reply text' : 'Post text'}
          placeholder={isReply ? 'Write a reply…' : 'What\'s new?'}
          value={text}
          rows={2}
          onChange={(event) => setText(event.target.value)}
        />
        <Failure error={error} />
        <div className="composer-actions">
          <span className={'character-count' + (length > POST_LIMIT ? ' over-limit' : '')}>{length} / {POST_LIMIT}</span>
          <button className="button primary" disabled={busy || !text.trim() || length > POST_LIMIT}>
            {isReply ? 'Reply' : 'Post'}
          </button>
        </div>
      </div>
    </form>
  )
}

export function PostCard({ post, onChange, onDelete }: {
  post: Post
  onChange: (post: Post) => void
  onDelete: () => void
}) {
  const { account } = useSession()
  const location = useLocation()
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [reporting, setReporting] = useState(false)
  const [reported, setReported] = useState(false)
  const path = '/posts/' + post.id
  const profile = '/u/' + post.author.username

  async function mutate(action: () => Promise<void>) {
    if (pending) return
    setPending(true)
    setError('')
    try {
      await action()
    } catch (failure) {
      setError(messageOf(failure))
    } finally {
      setPending(false)
    }
  }

  return (
    <article className="post">
      <Link to={profile} aria-label={'Profile for @' + post.author.username}><Avatar user={post.author} /></Link>
      <div className="post-body">
        <div className="post-heading">
          <Link to={profile} className="post-author">{post.author.display_name}</Link>
          <span className="muted post-handle">@{post.author.username}</span>
          <Link to={path} className="post-date muted">
            <time title={displayDate(post.created_at)} dateTime={post.created_at}>{relativeDate(post.created_at)}</time>
          </Link>
        </div>
        {post.parent_id !== null && !location.pathname.startsWith('/posts/') && (
          <Link to={'/posts/' + post.parent_id} className="text-button reply-context">View parent discussion</Link>
        )}
        <p className={'post-text' + (post.text === null ? ' muted deleted' : '')}>{post.text ?? 'This post was deleted.'}</p>
        <div className="post-actions">
          <Link to={path} className="post-action" aria-label={'Open discussion. Replies: ' + post.replies}>
            <MessageCircle size={18} /><span>{post.replies}</span>
          </Link>
          {post.text !== null && !account && (
            <Link className="post-action" to="/login" aria-label="Sign in to like this post" state={{ from: location.pathname }}>
              <Heart size={18} /><span>{post.likes}</span>
            </Link>
          )}
          {post.text !== null && account && (
            <button
              className={'post-action' + (post.liked ? ' liked' : '')}
              aria-label={post.liked ? 'Unlike' : 'Like'}
              aria-pressed={post.liked}
              title={account.permissions.includes('like') ? undefined : 'You need permission to like posts'}
              disabled={pending || !account.permissions.includes('like')}
              onClick={() => mutate(async () => onChange(await send<Post>(path + '/like', post.liked ? 'DELETE' : 'PUT')))}
            >
              <Heart size={18} fill={post.liked ? 'currentColor' : 'none'} /><span>{post.likes}</span>
            </button>
          )}
          {post.can_delete && (
            <button
              className="post-action post-delete"
              type="button"
              onClick={() => { setReporting(false); setConfirmDelete(!confirmDelete) }}
              disabled={pending}
              title="Delete post"
              aria-label="Delete post"
              aria-expanded={confirmDelete}
            ><Trash2 size={17} /></button>
          )}
          {post.text !== null && account && account.id !== post.author.id && !reported && (
            <button type="button" className="post-action" aria-label="Report post" title="Report post"
              aria-expanded={reporting} onClick={() => { setConfirmDelete(false); setReporting(!reporting) }}>
              <Flag size={16} />
            </button>
          )}
          {reported && <span className="muted report-sent" role="status">Report sent</span>}
        </div>
        {reporting && post.text !== null && account && account.id !== post.author.id && (
          <ReportForm postId={post.id} onCancel={() => setReporting(false)} onSent={() => {
            setReporting(false)
            setReported(true)
          }} />
        )}
        {confirmDelete && (
          <div className="confirmation">
            <span>Delete this post?</span>
            <button className="button danger" disabled={pending} onClick={() => mutate(async () => {
              await send(path, 'DELETE')
              setConfirmDelete(false)
              onDelete()
            })}>Delete</button>
            <button className="text-button" onClick={() => setConfirmDelete(false)}>Cancel</button>
          </div>
        )}
        <Failure error={error} />
      </div>
    </article>
  )
}

export function PostsList({ posts, empty, keepDeleted = false }: {
  posts: ReturnType<typeof usePage<Post>>
  empty: ReactNode
  keepDeleted?: boolean
}) {
  return (
    <>
      <Failure error={posts.error} retry={posts.refresh} />
      {posts.loading && !posts.data && <Loading />}
      {posts.data?.items.length === 0 && empty}
      {posts.data?.items.map((post) => (
        <PostCard
          key={post.id}
          post={post}
          onChange={(changed) => posts.update((page) => ({
            ...page,
            items: page.items.map((item) => item.id === changed.id ? changed : item),
          }))}
          onDelete={() => posts.update((page) => ({
            ...page,
            items: keepDeleted
              ? page.items.map((item) => item.id === post.id ? { ...item, text: null, can_delete: false } : item)
              : page.items.filter((item) => item.id !== post.id),
          }))}
        />
      ))}
      {posts.data?.next_cursor != null && (
        <LoadMore load={posts.loadMore} busy={posts.loadingMore} error={posts.moreError} />
      )}
    </>
  )
}
