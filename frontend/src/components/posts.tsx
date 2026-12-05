import { Feather, Heart, MessageCircle, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { Link, useLocation } from 'react-router'
import { messageOf, send } from '../api'
import type { usePage } from '../resources'
import { useSession } from '../session'
import type { Post } from '../types'
import { Avatar, displayDate, Failure, Loading, LoadMore, relativeDate } from './common'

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
          <strong>{isReply ? 'Присоединяйтесь к разговору' : 'Есть чем поделиться?'}</strong>
          <p className="muted">{isReply ? 'Войдите, чтобы ответить.' : 'Войдите, чтобы написать пост.'}</p>
        </div>
        <Link className="button secondary" to="/login" state={{ from: location.pathname }}>Войти</Link>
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
          aria-label={isReply ? 'Текст ответа' : 'Текст публикации'}
          placeholder={isReply ? 'Напишите ответ…' : 'Что у вас нового?'}
          value={text}
          rows={2}
          onChange={(event) => setText(event.target.value)}
        />
        <Failure error={error} />
        <div className="composer-actions">
          <span className={'character-count' + (length > POST_LIMIT ? ' over-limit' : '')}>{length} / {POST_LIMIT}</span>
          <button className="button primary" disabled={busy || !text.trim() || length > POST_LIMIT}>
            {isReply ? 'Ответить' : 'Опубликовать'}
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
      <Link to={profile} aria-label={'Профиль @' + post.author.username}><Avatar user={post.author} /></Link>
      <div className="post-body">
        <div className="post-heading">
          <Link to={profile} className="post-author">{post.author.display_name}</Link>
          <span className="muted post-handle">@{post.author.username}</span>
          <Link to={path} className="post-date muted">
            <time title={displayDate(post.created_at)} dateTime={post.created_at}>{relativeDate(post.created_at)}</time>
          </Link>
        </div>
        {post.parent_id !== null && !location.pathname.startsWith('/posts/') && (
          <Link to={'/posts/' + post.parent_id} className="text-button reply-context">Ответ в обсуждении</Link>
        )}
        <p className={'post-text' + (post.text === null ? ' muted deleted' : '')}>{post.text ?? 'Публикация удалена.'}</p>
        <div className="post-actions">
          <Link to={path} className="post-action" aria-label={'Открыть обсуждение. Ответов: ' + post.replies}>
            <MessageCircle size={18} /><span>{post.replies}</span>
          </Link>
          {post.text !== null && !account && (
            <Link className="post-action" to="/login" aria-label="Войти, чтобы поставить отметку" state={{ from: location.pathname }}>
              <Heart size={18} /><span>{post.likes}</span>
            </Link>
          )}
          {post.text !== null && account && (
            <button
              className={'post-action' + (post.liked ? ' liked' : '')}
              aria-label={post.liked ? 'Убрать отметку' : 'Поставить отметку «Нравится»'}
              aria-pressed={post.liked}
              title={account.permissions.includes('like') ? undefined : 'Для отметок нужно разрешение'}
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
              onClick={() => setConfirmDelete(!confirmDelete)}
              disabled={pending}
              title="Удалить публикацию"
              aria-label="Удалить публикацию"
              aria-expanded={confirmDelete}
            ><Trash2 size={17} /></button>
          )}
        </div>
        {confirmDelete && (
          <div className="confirmation">
            <span>Удалить публикацию?</span>
            <button className="button danger" disabled={pending} onClick={() => mutate(async () => {
              await send(path, 'DELETE')
              setConfirmDelete(false)
              onDelete()
            })}>Удалить</button>
            <button className="text-button" onClick={() => setConfirmDelete(false)}>Отмена</button>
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
