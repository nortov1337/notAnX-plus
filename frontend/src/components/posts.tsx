import { Bookmark, ChevronDown, ChevronUp, Ellipsis, Feather, Flag, Heart, MessageCircle, Paperclip, Trash2, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { Link, useLocation } from 'react-router'
import { api, messageOf, send } from '../api'
import { usePage } from '../resources'
import { useSession } from '../session'
import type { Post, PostSummary } from '../types'
import { Avatar, displayDate, Failure, Loading, LoadMore, relativeDate } from './common'
import { ReportForm } from './report-form'

const POST_LIMIT = 280
const MAX_REPLY_ATTACHMENTS = 2
const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024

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
  const [files, setFiles] = useState<File[]>([])
  const field = useRef<HTMLTextAreaElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const isReply = parentId !== undefined
  const length = Array.from(text).length

  useEffect(() => {
    if (focus) field.current?.focus()
  }, [focus, account])

  if (loading) return null
  if (!account) {
    if (isReply) return null
    return (
      <div className="guest-composer">
        <span className="guest-icon"><Feather size={21} /></span>
        <div>
          <strong>Have something to share?</strong>
          <p className="muted">Sign in to write a post.</p>
        </div>
        <Link className="button secondary" to="/login" state={{ from: location.pathname }}>Sign in</Link>
      </div>
    )
  }
  if (!account.permissions.includes(isReply ? 'reply' : 'publish')) return null

  function addFiles(selected: File[]) {
    if (files.length + selected.length > MAX_REPLY_ATTACHMENTS) {
      setError('You can attach up to 2 files.')
    } else if (selected.some((file) => file.size > MAX_ATTACHMENT_BYTES)) {
      setError('Each attachment can be up to 5 MB.')
    } else {
      setFiles([...files, ...selected])
      setError('')
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy || !text.trim() || length > POST_LIMIT) return
    setBusy(true)
    setError('')
    try {
      let post: Post
      if (files.length > 0) {
        const body = new FormData()
        body.set('text', text)
        for (const file of files) body.append('attachments', file)
        post = await api<Post>('/posts/' + parentId + '/replies', { method: 'POST', body })
      } else {
        post = await send<Post>('/posts', 'POST', { text, parent_id: parentId })
      }
      setText('')
      setFiles([])
      onPost(post)
    } catch (failure) {
      setError(messageOf(failure))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className={isReply ? 'composer reply-composer' : 'composer'} onSubmit={submit}>
      {!isReply && <Avatar user={account} />}
      <div className="composer-body">
        <textarea
          ref={field}
          aria-label={isReply ? 'Reply text' : 'Post text'}
          placeholder={isReply ? 'Write a reply…' : 'What\'s new?'}
          value={text}
          rows={isReply ? 1 : 2}
          disabled={busy}
          onChange={(event) => setText(event.target.value)}
        />
        <Failure error={error} />
        <div className="composer-actions">
          <span className={'character-count' + (length > POST_LIMIT ? ' over-limit' : '')}>{length} / {POST_LIMIT}</span>
          {isReply && (
            <>
              <input ref={fileInput} type="file" multiple hidden onChange={(event) => {
                addFiles(Array.from(event.currentTarget.files ?? []))
                event.currentTarget.value = ''
              }} />
              <button type="button" className="post-action" aria-label="Attach files" title="Attach files (up to 2)"
                disabled={busy || files.length >= MAX_REPLY_ATTACHMENTS} onClick={() => fileInput.current?.click()}>
                <Paperclip size={17} />
              </button>
            </>
          )}
          <button className="button primary" disabled={busy || !text.trim() || length > POST_LIMIT}>
            {isReply ? 'Reply' : 'Post'}
          </button>
        </div>
        {files.length > 0 && (
          <ul className="post-attachments">
            {files.map((file, index) => (
              <li key={index}><span>{file.name}</span>
                <button className="post-action" type="button" aria-label={'Remove ' + file.name} disabled={busy}
                  onClick={() => {
                    setFiles(files.filter((_, position) => position !== index))
                    setError('')
                  }}><X size={15} /></button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </form>
  )
}

interface PostCardProps {
  post: PostSummary
  onChange: (post: Partial<Pick<Post, 'likes' | 'liked' | 'saved'>>) => void | Promise<void>
  onDelete: () => void | Promise<void>
}

function PostCard({ post, onChange, onDelete, replyActions, replyComposer, avatarSize, showParent = true }: PostCardProps & {
  replyActions?: ReactNode
  replyComposer?: ReactNode
  avatarSize?: number
  showParent?: boolean
}) {
  const { account } = useSession()
  const location = useLocation()
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [reporting, setReporting] = useState(false)
  const [reported, setReported] = useState(false)
  const menu = useRef<HTMLDetailsElement>(null)
  const menuTrigger = useRef<HTMLElement>(null)
  const path = '/posts/' + post.id
  const profile = '/u/' + post.author.username

  function closeMenu() {
    if (menu.current) menu.current.open = false
    menuTrigger.current?.focus()
  }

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
      <Link to={profile} aria-label={'Profile for @' + post.author.username}><Avatar user={post.author} size={avatarSize} /></Link>
      <div className="post-body">
        <div className="post-heading">
          <Link to={profile} className="post-author">{post.author.display_name}</Link>
          <span className="muted post-handle">@{post.author.username}</span>
          <Link to={path} className="post-date muted">
            <time title={displayDate(post.created_at)} dateTime={post.created_at}>{relativeDate(post.created_at)}</time>
          </Link>
        </div>
        {showParent && post.parent_id !== null && !location.pathname.startsWith('/posts/') && (
          <Link to={'/posts/' + post.parent_id} className="text-button reply-context">View parent discussion</Link>
        )}
        <p className={'post-text' + (post.text === null ? ' muted deleted' : '')}>{post.text ?? 'This post was deleted.'}</p>
        {post.text !== null && post.attachments.length > 0 && (
          <ul className="post-attachments">
            {post.attachments.map(({ id, name }) => (
              <li key={id}><a href={'/api' + path + '/attachments/' + id} download={name}>
                <Paperclip size={15} />{name}
              </a></li>
            ))}
          </ul>
        )}
        <div className="post-actions">
          {replyActions ?? (
            <Link to={path} className="post-action" aria-label={'Open discussion. Replies: ' + post.replies}>
              <MessageCircle size={18} /><span>{post.replies}</span>
            </Link>
          )}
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
              onClick={() => mutate(async () => {
                const { likes, liked } = await send<Post>(path + '/like', post.liked ? 'DELETE' : 'PUT')
                await onChange({ likes, liked })
              })}
            >
              <Heart size={18} fill={post.liked ? 'currentColor' : 'none'} /><span>{post.likes}</span>
            </button>
          )}
          {replyComposer}
          {reported && <span className="muted report-sent" role="status">Report sent</span>}
          {post.text !== null && account && (
            <details className="post-menu" ref={menu}
              onBlur={(event) => {
                if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) {
                  event.currentTarget.open = false
                }
              }}
              onKeyDown={(event) => {
                if (event.key === 'Escape' && menu.current?.open) closeMenu()
              }}>
              <summary className="post-action" aria-label="Post actions" title="Post actions" ref={menuTrigger}>
                <Ellipsis size={19} />
              </summary>
              <div className="post-menu-options">
                <button type="button" disabled={pending} onClick={() => {
                  closeMenu()
                  void mutate(async () => {
                    const saved = !post.saved
                    await send(path + '/bookmark', saved ? 'PUT' : 'DELETE')
                    await onChange({ saved })
                  })
                }}>
                  <Bookmark size={16} fill={post.saved ? 'currentColor' : 'none'} />
                  {post.saved ? 'Remove bookmark' : 'Save'}
                </button>
                {post.can_delete && (
                  <button type="button" disabled={pending} onClick={() => {
                    closeMenu()
                    setReporting(false)
                    setConfirmDelete(!confirmDelete)
                  }}><Trash2 size={16} /> Delete post</button>
                )}
                {account.id !== post.author.id && !reported && (
                  <button type="button" onClick={() => {
                    closeMenu()
                    setConfirmDelete(false)
                    setReporting(!reporting)
                  }}><Flag size={16} /> Report post</button>
                )}
              </div>
            </details>
          )}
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
              await onDelete()
            })}>Delete</button>
            <button className="text-button" onClick={() => setConfirmDelete(false)}>Cancel</button>
          </div>
        )}
        <Failure error={error} />
      </div>
    </article>
  )
}

export function ReplyBranch({ post, onChange, onDelete, onDiscussionChange, root = false, threaded = false }: Omit<PostCardProps, 'post'> & {
  post: Post
  onDiscussionChange: (post: Pick<Post, 'replies' | 'top_reply'>) => void
  root?: boolean
  threaded?: boolean
}) {
  const { account, loading } = useSession()
  const location = useLocation()
  const [expanded, setExpanded] = useState(root || threaded)
  const [error, setError] = useState('')
  const refreshId = useRef(0)
  const acceptsReplies = !loading && post.text !== null && !post.reply_limit_reached
  const canReply = acceptsReplies && account !== null && account.permissions.includes('reply')
  const count = post.replies
  const path = '/posts/' + post.id
  const showReplies = expanded && count > 0
  const hasReplies = showReplies || post.top_reply !== null
  const replies = usePage<Post>(path + '/replies', showReplies)

  async function refreshDiscussion() {
    const requestId = ++refreshId.current
    setError('')
    try {
      const { replies, top_reply } = await api<Post>(path)
      if (requestId === refreshId.current) onDiscussionChange({ replies, top_reply })
    } catch (failure) {
      if (requestId === refreshId.current) setError(messageOf(failure))
    }
  }

  return (
    <div className={'reply-branch' + (root ? ' discussion' : threaded ? '' : ' feed-discussion') + (hasReplies ? ' has-replies' : '')}>
      <PostCard
        post={post}
        onChange={onChange}
        onDelete={onDelete}
        avatarSize={threaded && !root ? 32 : undefined}
        showParent={!threaded}
        replyActions={threaded || root ? <>
          {acceptsReplies && !account && (
            <Link className="post-action reply-action" to="/login" state={{ from: location.pathname }}>
              <MessageCircle size={16} aria-hidden="true" /> Reply
            </Link>
          )}
          {count > 0 && (
            <button type="button" className="post-action" aria-expanded={expanded}
              onClick={() => setExpanded(!expanded)}>
              {expanded ? <ChevronUp size={16} aria-hidden="true" /> : <ChevronDown size={16} aria-hidden="true" />}
              {count} {count === 1 ? 'reply' : 'replies'}
            </button>
          )}
        </> : count > 0 ? (
          <button type="button" className="post-action" aria-expanded={expanded}
            aria-label={(expanded ? 'Hide replies. ' : 'Show replies. ') + count}
            onClick={() => setExpanded(!expanded)}>
            <MessageCircle size={18} aria-hidden="true" /><span>{count}</span>
          </button>
        ) : undefined}
        replyComposer={canReply && <Composer parentId={post.id} onPost={(reply) => {
          if (showReplies) {
            replies.update((page) => page.items.some((item) => item.id === reply.id)
              ? page
              : { ...page, items: [reply, ...page.items] })
            if (replies.loading || !replies.data) replies.refresh()
          }
          void refreshDiscussion()
        }} />}
      />
      <Failure error={error} retry={refreshDiscussion} />
      {showReplies ? (
        <div className="reply-children">
          <PostsList posts={replies} empty={null} threaded onRepliesChange={refreshDiscussion} />
        </div>
      ) : post.top_reply && (
        <div className="reply-children reply-preview">
          <PostCard key={post.top_reply.id} post={post.top_reply} avatarSize={32} showParent={false}
            onChange={refreshDiscussion} onDelete={refreshDiscussion} />
        </div>
      )}
    </div>
  )
}

export function PostsList({ posts, empty, threaded = false, bookmarks = false, onRepliesChange }: {
  posts: ReturnType<typeof usePage<Post>>
  empty: ReactNode
  threaded?: boolean
  bookmarks?: boolean
  onRepliesChange?: () => Promise<void>
}) {
  function updatePost(id: number, change: (post: Post) => Post) {
    posts.update((page) => ({
      ...page,
      items: page.items.map((post) => post.id === id ? change(post) : post),
    }))
  }

  function removePost(id: number) {
    posts.update((page) => ({ ...page, items: page.items.filter((item) => item.id !== id) }))
  }

  return (
    <>
      <Failure error={posts.error} retry={posts.refresh} />
      {posts.loading && !posts.data && <Loading />}
      {posts.data?.items.length === 0 && posts.data.next_cursor === null && empty}
      {posts.data?.items.map((post) => {
        const card: PostCardProps = {
          post,
          onChange: async (change) => {
            if (bookmarks && change.saved === false) {
              removePost(post.id)
            } else {
              updatePost(post.id, (current) => ({ ...current, ...change }))
            }
            await onRepliesChange?.()
          },
          onDelete: async () => {
            if (threaded) {
              updatePost(post.id, (current) => ({ ...current, text: null, can_delete: false }))
            } else {
              removePost(post.id)
            }
            await onRepliesChange?.()
          },
        }
        return <ReplyBranch key={post.id} {...card} post={post} threaded={threaded}
          onDiscussionChange={(change) => updatePost(post.id, (current) => ({ ...current, ...change }))} />
      })}
      {posts.data?.next_cursor != null && (
        <LoadMore load={posts.loadMore} busy={posts.loadingMore} error={posts.moreError} />
      )}
    </>
  )
}
