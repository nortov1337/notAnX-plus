import { Bookmark, ChevronUp, House, LogIn, LogOut, MessageCircle, Moon, PanelLeftClose, PanelLeftOpen, Settings, Shield, Sun, UserRound, Users } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router'
import logo from '../assets/logo.png'
import { saveTheme, useResolvedTheme } from '../preferences'
import { useSession } from '../session'
import type { Account } from '../types'
import { Avatar, Failure } from './common'

function AccountMenu({ account }: { account: Account }) {
  const { logout } = useSession()
  const [open, setOpen] = useState(false)
  const container = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const firstLink = useRef<HTMLAnchorElement>(null)
  const menuId = useId()

  useEffect(() => {
    if (!open) return
    firstLink.current?.focus()

    function dismiss(event: PointerEvent) {
      if (event.target instanceof Node && !container.current?.contains(event.target)) setOpen(false)
    }

    document.addEventListener('pointerdown', dismiss)
    return () => document.removeEventListener('pointerdown', dismiss)
  }, [open])

  function close() {
    setOpen(false)
    trigger.current?.focus()
  }

  return (
    <div className="account-menu" ref={container}
      onKeyDown={(event) => {
        if (open && event.key === 'Escape') {
          event.preventDefault()
          close()
        }
      }}
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false)
      }}
    >
      <button type="button" className="user-row account-trigger" ref={trigger}
        aria-label={'Account menu for @' + account.username} title={'@' + account.username}
        aria-expanded={open} aria-controls={menuId} onClick={() => setOpen(!open)}>
        <Avatar user={account} size={34} />
        <span className="user-copy">
          <strong>{account.display_name}</strong>
          <span className="muted">@{account.username}</span>
        </span>
        <ChevronUp className="account-chevron" size={17} />
      </button>
      <div className="account-popover" id={menuId} hidden={!open}>
        <Link ref={firstLink} to={'/u/' + account.username} onClick={close}>
          <UserRound size={18} />Profile
          {account.friend_requests > 0 && (
            <span className="menu-badge" aria-label={account.friend_requests + ' friend requests'}>
              {account.friend_requests}
            </span>
          )}
        </Link>
        <Link to="/settings" onClick={close}><Settings size={18} />Settings</Link>
        <button type="button" onClick={() => { close(); void logout() }}><LogOut size={18} />Logout</button>
        {account.can_access_admin && (
          <Link className="account-admin" to="/admin" onClick={close}><Shield size={18} />Admin</Link>
        )}
      </div>
    </div>
  )
}

function ThemeToggle() {
  const theme = useResolvedTheme()
  const next = theme === 'dark' ? 'light' : 'dark'
  const Icon = next === 'light' ? Sun : Moon

  return (
    <button type="button" className="theme-toggle" title={'Switch to ' + next + ' theme'}
      aria-label={'Switch to ' + next + ' theme'} onClick={() => saveTheme(next)}>
      <Icon size={21} />
      <span>{next === 'light' ? 'Light' : 'Dark'}</span>
    </button>
  )
}

function Sidebar({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
  const { account, loading } = useSession()
  const { pathname } = useLocation()
  const toggleLabel = collapsed ? 'Expand sidebar' : 'Collapse sidebar'
  const ToggleIcon = collapsed ? PanelLeftOpen : PanelLeftClose

  return (
    <aside className="sidebar">
      <div className="sidebar-header">
        <Link className="brand" to="/" aria-label="notAnX+ feed">
          <img src={logo} width="40" height="32" alt="" />
          <span>notAnX<b>+</b></span>
        </Link>
        <button type="button" className="icon-button sidebar-toggle" title={toggleLabel}
          aria-label={toggleLabel} aria-expanded={!collapsed} onClick={onToggle}>
          <ToggleIcon size={20} />
        </button>
      </div>
      <ThemeToggle />
      <nav className="navigation" aria-label="Main navigation">
        <NavLink to="/" end title="Feed" aria-label="Feed"><House size={21} /><span>Feed</span></NavLink>
        {account && (
          <NavLink to="/following" title="Following" aria-label="Following">
            <Users size={21} /><span>Following</span>
          </NavLink>
        )}
        {account && (
          <NavLink to="/messages" title="Messages" aria-label="Messages">
            <MessageCircle size={21} /><span>Messages</span>
          </NavLink>
        )}
        {account && (
          <NavLink to="/bookmarks" title="Bookmarks" aria-label="Bookmarks">
            <Bookmark size={21} /><span>Bookmarks</span>
          </NavLink>
        )}
      </nav>
      <div className="sidebar-account">
        {account && <AccountMenu key={pathname + ':' + account.id} account={account} />}
        {!account && !loading && (
          <Link className="button secondary sign-in-link" to="/login" title="Sign in" aria-label="Sign in">
            <LogIn size={18} /><span>Sign in</span>
          </Link>
        )}
      </div>
    </aside>
  )
}

export function Layout() {
  const { account, error } = useSession()
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('notanx:sidebar-collapsed') === 'true')

  function toggleSidebar() {
    localStorage.setItem('notanx:sidebar-collapsed', String(!collapsed))
    setCollapsed(!collapsed)
  }

  return (
    <div className={'shell' + (collapsed ? ' sidebar-collapsed' : '')}>
      <a className="skip-link" href="#main">Skip to content</a>
      <Sidebar collapsed={collapsed} onToggle={toggleSidebar} />
      <main id="main" className="main-column">
        <Failure error={error} />
        <Outlet key={account?.id ?? 'guest'} />
      </main>
    </div>
  )
}
