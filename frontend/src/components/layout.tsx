import { Compass, Feather, House, LogOut, Shield, UserRound } from 'lucide-react'
import { Link, NavLink, Outlet } from 'react-router'
import { useSession } from '../session'
import { Avatar, Failure } from './common'

function Sidebar() {
  const { account, loading, logout } = useSession()
  const canPublish = account?.permissions.includes('publish')
  return (
    <aside className="sidebar">
      <Link className="brand" to="/" aria-label="notAnX+ feed">
        <img src="/favicon.svg" width="38" height="38" alt="" />
        <span>notAnX<b>+</b></span>
      </Link>
      <nav className="navigation" aria-label="Main navigation">
        <NavLink to="/" end title="Feed"><House size={21} /><span>Feed</span></NavLink>
        <NavLink to="/people" title="People"><Compass size={21} /><span>People</span></NavLink>
        {account && (
          <NavLink to={'/u/' + account.username} title="Profile"><UserRound size={21} /><span>Profile</span></NavLink>
        )}
        {account?.can_access_admin && (
          <NavLink to="/admin" title="Admin dashboard"><Shield size={21} /><span>Admin</span></NavLink>
        )}
      </nav>
      {canPublish && (
        <Link
          className="button primary quick-compose"
          to="/?compose=1"
          title="Write a post"
          onClick={() => document.getElementById('composer-text')?.focus()}
        >
          <Feather size={18} /><span>Write a post</span>
        </Link>
      )}
      <div className="sidebar-account">
        {account && (
          <>
            <Link className="user-row" to={'/u/' + account.username} aria-label={'My profile, @' + account.username}>
              <Avatar user={account} size={36} />
              <span className="user-copy">
                <strong>{account.display_name}</strong>
                <span className="muted">@{account.username}</span>
              </span>
            </Link>
            <button className="icon-button" title="Sign out" aria-label="Sign out" onClick={logout}><LogOut size={18} /></button>
          </>
        )}
        {!account && !loading && <Link className="button secondary sign-in-link" to="/login">Sign in</Link>}
      </div>
    </aside>
  )
}

/*
function Community() {
  const navigate = useNavigate()
  const people = useResource<Page<User>>('/users?limit=4')
  function search(query: string) {
    navigate('/people' + (query ? '?q=' + encodeURIComponent(query) : ''))
  }
  return (
    <aside className="community" aria-label="Community">
      <SearchForm onSearch={search} />
      <section className="community-panel">
        <h2>New members</h2>
        <Failure error={people.error} retry={people.refresh} />
        {people.data?.items.map((user) => <UserRow user={user} key={user.id} />)}
        {people.data?.items.length === 0 && <p className="muted">New members will appear here.</p>}
        <Link className="text-button" to="/people">All members</Link>
      </section>
    </aside>
  )
}

*/

export function Layout() {
  const { account, error } = useSession()
  return (
    <div className="shell">
      <a className="skip-link" href="#main">Skip to content</a>
      <Sidebar />
      <main id="main" className="main-column">
        <Failure error={error} />
        <Outlet key={account?.id ?? 'guest'} />
      </main>
      {/* <Community key={account?.id ?? 'guest'} /> */}
    </div>
  )
}
