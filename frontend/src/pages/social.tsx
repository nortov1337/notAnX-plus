import { AudioLines, CalendarDays, Pencil, Search } from 'lucide-react'
import { Link, useParams, useSearchParams } from 'react-router'
import { Avatar, Badges, displayDate, Empty, Failure, Loading, SearchForm } from '../components/common'
import { Composer, PostsList, ReplyBranch } from '../components/posts'
import { AvatarPicker, BannerPicker } from '../components/profile-image'
import { usePage, useResource } from '../resources'
import { useSession } from '../session'
import type { Post, User } from '../types'

export function Feed() {
  const [query, setQuery] = useSearchParams()
  const search = Array.from((query.get('q') ?? '').trim()).slice(0, 280).join('')
  const posts = usePage<Post>(search ? '/posts?q=' + encodeURIComponent(search) : '/posts')

  function searchPosts(value: string) {
    const next = new URLSearchParams(query)
    if (value) next.set('q', value)
    else next.delete('q')
    setQuery(next)
  }

  return (
    <>
      <header className="page-header header-inline feed-header">
        <h1>Feed</h1>
        <div className="feed-search">
          <SearchForm initial={search} label="Search posts" placeholder="Search posts" maxLength={280} onSearch={searchPosts} />
          {search && <button className="text-button" type="button" onClick={() => searchPosts('')}>Clear search</button>}
        </div>
      </header>
      <Composer onPost={posts.refresh} focus={query.has('compose')} />
      <PostsList posts={posts} empty={search
        ? <Empty icon={<Search size={26} />} title="No matching posts" />
        : <Empty icon={<AudioLines size={27} />} title="The feed is quiet">New posts will appear here.</Empty>
      } />
    </>
  )
}

export function Thread() {
  const { id } = useParams()
  const path = '/posts/' + id
  const thread = useResource<Post>(path)
  const post = thread.data
  return (
    <>
      <header className="page-header header-inline">
        <h1>Discussion</h1>
        <Link className="text-button" to={post?.parent_id ? '/posts/' + post.parent_id : '/'}>{post?.parent_id ? 'Back to parent post' : 'Back to feed'}</Link>
      </header>
      <Failure error={thread.error} retry={thread.refresh} />
      {thread.loading && !post && <Loading />}
      {post && (
        <ReplyBranch
          key={post.id}
          post={post}
          root
          onChange={({ likes, liked }) => thread.update((current) => ({ ...current, likes, liked }))}
          onDelete={() => thread.update((current) => ({ ...current, text: null, can_delete: false }))}
          onDiscussionChange={(change) => thread.update((current) => ({ ...current, ...change }))}
        />
      )}
    </>
  )
}

export function Profile() {
  const { username } = useParams()
  const path = '/users/' + encodeURIComponent(username ?? '')
  const profile = useResource<User>(path)
  const posts = usePage<Post>(path + '/posts')
  const { account } = useSession()
  const user = profile.data
  const isSelf = account?.id === user?.id
  return (
    <>
      <header className="page-header header-inline">
        <h1>Profile</h1>
        <Link className="text-button" to="/">Back to feed</Link>
      </header>
      <Failure error={profile.error} retry={profile.refresh} />
      {profile.loading && !user && <Loading />}
      {user && (
        <>
          <div className="profile-card">
            {isSelf
              ? <BannerPicker user={user} onUploaded={() => profile.refresh()} />
              : <div className={user.banner_url ? 'profile-cover has-image' : 'profile-cover'}
                style={user.banner_url ? { backgroundImage: `url("${user.banner_url}")` } : undefined} />}
            <div className="profile-content">
              <div className="profile-top">
                {isSelf
                  ? <AvatarPicker user={user} onUploaded={() => profile.refresh()} />
                  : <Avatar user={user} size={72} />}
                {isSelf && (
                  <Link className="button secondary" to="/settings">
                    <Pencil size={15} /> Edit
                  </Link>
                )}
              </div>
              <h2>{user.display_name}</h2>
              <p className="muted">@{user.username}</p>
              {user.bio && <p className="profile-bio">{user.bio}</p>}
              <Badges user={user} />
              <p className="joined muted"><CalendarDays size={15} /> Joined {displayDate(user.created_at)}</p>
            </div>
          </div>
          <div className="section-heading"><h2>Posts</h2></div>
          <PostsList posts={posts} empty={<Empty icon={<AudioLines size={26} />} title="No posts yet" />} />
        </>
      )}
    </>
  )
}
