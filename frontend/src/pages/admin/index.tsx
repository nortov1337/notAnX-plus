import { AudioLines, ChartNoAxesCombined, ClipboardList, Flag, Info, Shield, UsersRound } from 'lucide-react'
import { Link, Navigate, NavLink, Outlet, useLocation } from 'react-router'
import { Empty, Loading } from '../../components/common'
import { useSession } from '../../session'
import type { Account, Permission } from '../../types'

type AdminAccess = Permission | 'owner'

const sections = [
  { path: 'overview', label: 'Overview', permission: 'view_analytics', icon: ChartNoAxesCombined },
  { path: 'roles', label: 'Roles', permission: 'manage_roles', icon: Shield },
  { path: 'members', label: 'Members', permission: 'manage_members', icon: UsersRound },
  { path: 'posts', label: 'Posts', permission: 'moderate_posts', icon: AudioLines },
  { path: 'reports', label: 'Reports', permission: 'moderate_posts', icon: Flag },
  { path: 'audit', label: 'Audit log', permission: 'view_audit_log', icon: ClipboardList },
  { path: 'info', label: 'Info', permission: 'owner', icon: Info },
] satisfies { path: string; label: string; permission: AdminAccess; icon: typeof Shield }[]

function canAccess(account: Account | null, permission: AdminAccess) {
  return permission === 'owner' ? account?.is_owner : account?.permissions.includes(permission)
}

export function AdminFrame() {
  const { account, loading } = useSession()
  const location = useLocation()
  const tabs = sections.filter((tab) => canAccess(account, tab.permission))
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
  const first = sections.find((tab) => canAccess(account, tab.permission))
  return first ? <Navigate to={first.path} replace /> : null
}

export function AdminGuard({ permission }: { permission: AdminAccess }) {
  const { account } = useSession()
  return canAccess(account, permission)
    ? <Outlet />
    : <Navigate to="/admin" replace />
}
