import { AudioLines, CalendarDays, Heart, LogIn, MessageCircle, Pencil, UserCheck, UserPlus, Users } from 'lucide-react'
import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { messageOf, send } from '../api'
import { Avatar, Badges, displayDate, Empty, Failure, Loading } from '../components/common'
import { FriendButton, FriendRequests } from '../components/friends'
import { Composer, PostsList, ReplyBranch } from '../components/posts'
import { AvatarPicker, BannerPicker } from '../components/profile-image'
import { SearchBox } from '../components/search'
import { usePage, useResource } from '../resources'
import { useSession } from '../session'
import type { Post, Profile as ProfileData } from '../types'

export function Feed({ following = false }: { following?: boolean }) {
  const { account, loading } = useSession()
  if (loading) return <Loading />
  if (following && !account) return <FollowingGuest />
  return <Timeline following={following} />
}

function FeedHeader({ title }: { title: string }) {
  return (
    <header className="page-header header-inline feed-header">
      <h1>{title}</h1>
      <div className="feed-search">
        <SearchBox />
      </div>
    </header>
  )
}

function FollowingGuest() {
  return (
    <>
      <FeedHeader title="Following" />
      <Empty icon={<Users size={27} />} title="Sign in to follow people">
        <Link className="button secondary" to="/login" state={{ from: '/following' }}>
          <LogIn size={17} /> Sign in
        </Link>
      </Empty>
    </>
  )
}

function Timeline({ following }: { following: boolean }) {
  const posts = usePage<Post>(following ? '/posts?feed=following' : '/posts')

  return (
    <>
      <FeedHeader title={following ? 'Following' : 'Feed'} />
      {!following && <Composer onPost={posts.refresh} />}
      <PostsList posts={posts} empty={following
        ? <Empty icon={<Users size={27} />} title="Your following feed is empty">
            Follow people to see their posts here.
          </Empty>
        : <Empty icon={<AudioLines size={27} />} title="The feed is quiet">New posts will appear here.</Empty>} />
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
  const profile = useResource<ProfileData>(path)
  const { account } = useSession()
  const user = profile.data
  const isSelf = account?.id === user?.id
  const [tab, setTab] = useState<ProfileTab>('posts')
  const [followPending, setFollowPending] = useState(false)
  const [followError, setFollowError] = useState('')
  const pages = {
    posts: usePage<Post>(path + '/posts', !!user && tab === 'posts'),
    replies: usePage<Post>(path + '/replies', !!user && tab === 'replies'),
    likes: usePage<Post>(path + '/likes', !!user && tab === 'likes'),
  }
  const active = profileTabs.find((item) => item.id === tab) ?? profileTabs[0]

  async function toggleFollow() {
    if (!user || followPending) return
    setFollowPending(true)
    setFollowError('')
    try {
      const updated = await send<ProfileData>(path + '/follow', user.is_following ? 'DELETE' : 'PUT')
      profile.update(() => updated)
    } catch (failure) {
      setFollowError(messageOf(failure))
    } finally {
      setFollowPending(false)
    }
  }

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
                <div className="profile-actions">
                  {isSelf && (
                    <Link className="button secondary" to="/settings">
                      <Pencil size={15} /> Edit
                    </Link>
                  )}
                  {!isSelf && account && (
                    <>
                      <button
                        type="button"
                        className={user.is_following ? 'button secondary' : 'button primary'}
                        disabled={followPending}
                        title={user.is_following ? 'Unfollow @' + user.username : 'Follow @' + user.username}
                        onClick={toggleFollow}
                      >
                        {user.is_following ? <UserCheck size={16} /> : <UserPlus size={16} />}
                        {user.is_following ? 'Following' : 'Follow'}
                      </button>
                      <FriendButton profile={user} onChange={(updated) => profile.update(() => updated)} />
                      {user.can_message ? (
                        <Link className="button secondary" to={'/messages/' + user.username}>
                          <MessageCircle size={16} /> Message
                        </Link>
                      ) : (
                        <button type="button" className="button secondary" disabled
                          title="This member does not accept messages from you">
                          <MessageCircle size={16} /> Message
                        </button>
                      )}
                    </>
                  )}
                  {!isSelf && !account && (
                    <Link className="button secondary" to="/login" state={{ from: path }}>
                      <UserPlus size={16} /> Follow
                    </Link>
                  )}
                </div>
              </div>
              <h2>{user.display_name}</h2>
              <p className="muted">@{user.username}</p>
              {user.bio && <p className="profile-bio">{user.bio}</p>}
              <p className="profile-stats">
                <span><strong>{user.followers}</strong> {user.followers === 1 ? 'Follower' : 'Followers'}</span>
                <span><strong>{user.following}</strong> Following</span>
                <span><strong>{user.friends}</strong> {user.friends === 1 ? 'Friend' : 'Friends'}</span>
              </p>
              <Failure error={followError} />
              <Badges user={user} />
              <p className="joined muted"><CalendarDays size={15} /> Joined {displayDate(user.created_at)}</p>
            </div>
          </div>
          {isSelf && account && <FriendRequests onChange={profile.refresh} />}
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
