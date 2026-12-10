import { AudioLines, CalendarDays, Heart, MessageCircle, Pencil } from 'lucide-react'
import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { Avatar, Badges, displayDate, Empty, Failure, Loading } from '../components/common'
import { Composer, PostsList, ReplyBranch } from '../components/posts'
import { AvatarPicker, BannerPicker } from '../components/profile-image'
import { SearchBox } from '../components/search'
import { usePage, useResource } from '../resources'
import { useSession } from '../session'
import type { Post, User } from '../types'

export function Feed() {
  const posts = usePage<Post>('/posts')

  return (
    <>
      <header className="page-header header-inline feed-header">
        <h1>Feed</h1>
        <div className="feed-search">
          <SearchBox />
        </div>
      </header>
      <Composer onPost={posts.refresh} />
      <PostsList posts={posts} empty={<Empty icon={<AudioLines size={27} />} title="The feed is quiet">New posts will appear here.</Empty>} />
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

const profileTabs = [
  {
    id: 'posts', label: 'Posts', icon: AudioLines,
    empty: <Empty icon={<AudioLines size={26} />} title="No posts yet" />,
  },
  {
    id: 'replies', label: 'Replies', icon: MessageCircle,
    empty: <Empty icon={<MessageCircle size={26} />} title="No replies yet" />,
  },
  {
    id: 'likes', label: 'Likes', icon: Heart,
    empty: <Empty icon={<Heart size={26} />} title="No liked posts yet" />,
  },
] as const

type ProfileTab = typeof profileTabs[number]['id']

export function Profile() {
  const { username } = useParams()
  const path = '/users/' + encodeURIComponent(username ?? '')
  const profile = useResource<User>(path)
  const { account } = useSession()
  const user = profile.data
  const isSelf = account?.id === user?.id
  const [tab, setTab] = useState<ProfileTab>('posts')
  const pages = {
    posts: usePage<Post>(path + '/posts', !!user && tab === 'posts'),
    replies: usePage<Post>(path + '/replies', !!user && tab === 'replies'),
    likes: usePage<Post>(path + '/likes', !!user && tab === 'likes'),
  }
  const active = profileTabs.find((item) => item.id === tab) ?? profileTabs[0]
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
          <nav className="profile-tabs" aria-label="Profile activity">
            {profileTabs.map(({ id, label, icon: Icon }) => (
              <button
                type="button"
                key={id}
                className={tab === id ? 'active' : undefined}
                aria-current={tab === id ? 'page' : undefined}
                onClick={() => setTab(id)}
              >
                <Icon size={16} /> {label}
              </button>
            ))}
          </nav>
          <PostsList posts={pages[tab]} empty={active.empty} />
        </>
      )}
    </>
  )
}
