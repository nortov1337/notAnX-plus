import { AudioLines, CalendarDays, MessageCircle, Pencil, UsersRound } from 'lucide-react'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { messageOf, send } from '../api'
import { Avatar, Badges, displayDate, Empty, Failure, Loading, LoadMore, SearchForm, UserRow } from '../components/common'
import { Composer, PostCard, PostsList } from '../components/posts'
import { usePage, useResource } from '../resources'
import { useSession } from '../session'
import type { Account, Post, User } from '../types'

export function Feed() {
  const [query] = useSearchParams()
  const posts = usePage<Post>('/posts')
  return (
    <>
      <header className="page-header"><h1>Лента</h1><p>Последние публикации сообщества</p></header>
      <Composer onPost={posts.refresh} focus={query.has('compose')} />
      <PostsList posts={posts} empty={
        <Empty icon={<AudioLines size={27} />} title="В ленте пока тихо">
          Здесь появятся первые публикации.
        </Empty>
      } />
    </>
  )
}

export function Thread() {
  const { id } = useParams()
  const path = '/posts/' + id
  const thread = useResource<Post>(path)
  const replies = usePage<Post>(path + '/replies')
  const post = thread.data
  return (
    <>
      <header className="page-header header-inline">
        <h1>Обсуждение</h1>
        <Link className="text-button" to={post?.parent_id ? '/posts/' + post.parent_id : '/'}>{post?.parent_id ? 'К предыдущему посту' : 'К ленте'}</Link>
      </header>
      <Failure error={thread.error} retry={thread.refresh} />
      {thread.loading && !post && <Loading />}
      {post && (
        <>
          <PostCard
            key={post.id}
            post={post}
            onChange={(updated) => thread.update(() => updated)}
            onDelete={() => thread.update((current) => ({ ...current, text: null, can_delete: false }))}
          />
          {post.text !== null && <Composer key={post.id} parentId={post.id} onPost={() => {
            thread.update((current) => ({ ...current, replies: current.replies + 1 }))
            replies.refresh()
          }} />}
          <PostsList posts={replies} keepDeleted empty={<Empty icon={<MessageCircle size={26} />} title="Ответов пока нет" />} />
        </>
      )}
    </>
  )
}

export function People() {
  const [query, setQuery] = useSearchParams()
  const search = query.get('q') ?? ''
  const people = usePage<User>('/users?q=' + encodeURIComponent(search))
  return (
    <>
      <header className="page-header"><h1>Люди</h1><p>Участники сообщества</p></header>
      <div className="page-section search-section">
        <SearchForm key={search} initial={search} onSearch={(value) => setQuery(value ? { q: value } : {})} />
      </div>
      <Failure error={people.error} retry={people.refresh} />
      {people.loading && !people.data && <Loading />}
      {people.data?.items.length === 0 && <Empty icon={<UsersRound size={26} />} title={search ? 'Никого не нашли' : 'Участников пока нет'} />}
      {people.data?.items.map((person) => (
        <div className="person" key={person.id}>
          <UserRow user={person} />
          <Badges user={person} />
        </div>
      ))}
      {people.data?.next_cursor != null && <LoadMore busy={people.loadingMore} error={people.moreError} load={people.loadMore} />}
    </>
  )
}

function ProfileForm({ user, close, onSave }: { user: User; close: () => void; onSave: (user: Account) => void }) {
  const [name, setName] = useState(user.display_name)
  const [bio, setBio] = useState(user.bio)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      onSave(await send<Account>('/me', 'PATCH', { display_name: name, bio }))
    } catch (failure) {
      setError(messageOf(failure))
    } finally {
      setBusy(false)
    }
  }
  return (
    <form className="profile-form fields" onSubmit={submit}>
      <label>Имя<input required maxLength={48} value={name} onChange={(event) => setName(event.target.value)} /></label>
      <label>О себе<textarea rows={3} maxLength={160} value={bio} onChange={(event) => setBio(event.target.value)} /></label>
      <Failure error={error} />
      <div className="form-actions">
        <button className="button primary" disabled={busy || !name.trim()}>Сохранить</button>
        <button className="button secondary" type="button" onClick={close}>Отмена</button>
      </div>
    </form>
  )
}

export function Profile() {
  const { username } = useParams()
  const path = '/users/' + encodeURIComponent(username ?? '')
  const profile = useResource<User>(path)
  const posts = usePage<Post>(path + '/posts')
  const { account, setAccount } = useSession()
  const [editing, setEditing] = useState<number>()
  const user = profile.data
  return (
    <>
      <header className="page-header header-inline">
        <h1>Профиль</h1>
        <Link className="text-button" to="/people">К участникам</Link>
      </header>
      <Failure error={profile.error} retry={profile.refresh} />
      {profile.loading && !user && <Loading />}
      {user && (
        <>
          <div className="profile-card">
            <div className="profile-cover" />
            <div className="profile-content">
              <div className="profile-top">
                <Avatar user={user} size={72} />
                {account?.id === user.id && (
                  <button className="button secondary" onClick={() => setEditing(editing === user.id ? undefined : user.id)}>
                    <Pencil size={15} /> Изменить
                  </button>
                )}
              </div>
              <h2>{user.display_name}</h2>
              <p className="muted">@{user.username}</p>
              {user.bio && <p className="profile-bio">{user.bio}</p>}
              <Badges user={user} />
              <p className="joined muted"><CalendarDays size={15} /> С {displayDate(user.created_at)}</p>
              {account?.id === user.id && editing === user.id && <ProfileForm key={user.id} user={user} close={() => setEditing(undefined)} onSave={(updated) => {
                setAccount(updated)
                profile.update(() => updated)
                posts.refresh()
                setEditing(undefined)
              }} />}
            </div>
          </div>
          <div className="section-heading"><h2>Публикации</h2></div>
          <PostsList posts={posts} empty={<Empty icon={<AudioLines size={26} />} title="Публикаций пока нет" />} />
        </>
      )}
    </>
  )
}
