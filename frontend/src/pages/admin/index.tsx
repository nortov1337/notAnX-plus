import { AudioLines, Shield, UsersRound } from 'lucide-react'
import { Link, Navigate, NavLink, Outlet, useLocation } from 'react-router'
import { Empty, Loading } from '../../components/common'
import { PostsList } from '../../components/posts'
import { usePage } from '../../resources'
import { useSession } from '../../session'
import type { Permission, Post } from '../../types'

const sections = [
  { path: 'roles', label: 'Roles', permission: 'manage_roles', icon: Shield },
  { path: 'members', label: 'Members', permission: 'manage_members', icon: UsersRound },
  { path: 'posts', label: 'Posts', permission: 'moderate_posts', icon: AudioLines },
] satisfies { path: string; label: string; permission: Permission; icon: typeof Shield }[]

export function AdminFrame() {
  const { account, loading } = useSession()
  const location = useLocation()
  const tabs = sections.filter((tab) => account?.permissions.includes(tab.permission))
  if (loading) return <Loading />
  if (!account) return <Navigate to="/login" state={{ from: location.pathname }} replace />

  return (
    <>
      <header className="page-header"><h1>Admin dashboard</h1></header>
      {tabs.length === 0
        ? <Empty icon={<Shield size={26} />} title="Access restricted"><Link className="text-button" to="/">Back to feed</Link></Empty>
        : <nav className="admin-tabs" aria-label="Admin sections">
          {tabs.map(({ path, label, icon: Icon }) => (
            <NavLink to={path} key={path}><Icon size={18} />{label}</NavLink>
          ))}
        </nav>}
      {tabs.length > 0 && <Outlet />}
    </>
  )
}

export function AdminHome() {
  const { account } = useSession()
  const first = sections.find((tab) => account?.permissions.includes(tab.permission))
  return first ? <Navigate to={first.path} replace /> : null
}

export function AdminGuard({ permission }: { permission: Permission }) {
  const { account } = useSession()
  return account?.permissions.includes(permission)
    ? <Outlet />
    : <Navigate to="/admin" replace />
}

export function ModerationPage() {
  const posts = usePage<Post>('/admin/posts')
  return (
    <>
      <div className="admin-heading moderation-heading">
        <div><h2>Posts</h2><p className="muted">Latest posts and replies from the community.</p></div>
      </div>
      <PostsList posts={posts} empty={<Empty icon={<AudioLines size={26} />} title="No posts yet" />} />
    </>
  )
}
