import { Compass, Feather, House, LogOut, Shield, UserRound } from 'lucide-react'
import { Link, NavLink, Outlet, useMatch, useNavigate } from 'react-router'
import { useResource } from '../resources'
import { useSession } from '../session'
import type { Page, User } from '../types'
import { Avatar, Failure, SearchForm, UserRow } from './common'

function Sidebar() {
  const { account, loading, logout } = useSession()
  const canPublish = account?.permissions.includes('publish')
  return (
    <aside className="sidebar">
      <Link className="brand" to="/" aria-label="notAnX+, лента">
        <img src="/favicon.svg" width="38" height="38" alt="" />
        <span>notAnX<b>+</b></span>
      </Link>
      <nav className="navigation" aria-label="Основная навигация">
        <NavLink to="/" end title="Лента"><House size={21} /><span>Лента</span></NavLink>
        <NavLink to="/people" title="Люди"><Compass size={21} /><span>Люди</span></NavLink>
        {account && (
          <NavLink to={'/u/' + account.username} title="Профиль"><UserRound size={21} /><span>Профиль</span></NavLink>
        )}
        {account?.can_access_admin && (
          <NavLink to="/admin" title="Панель управления"><Shield size={21} /><span>Управление</span></NavLink>
        )}
      </nav>
      {canPublish && (
        <Link
          className="button primary quick-compose"
          to="/?compose=1"
          title="Написать пост"
          onClick={() => document.getElementById('composer-text')?.focus()}
        >
          <Feather size={18} /><span>Написать пост</span>
        </Link>
      )}
      <div className="sidebar-account">
        {account && (
          <>
            <Link className="user-row" to={'/u/' + account.username} aria-label={'Мой профиль, @' + account.username}>
              <Avatar user={account} size={36} />
              <span className="user-copy">
                <strong>{account.display_name}</strong>
                <span className="muted">@{account.username}</span>
              </span>
            </Link>
            <button className="icon-button" title="Выйти" aria-label="Выйти" onClick={logout}><LogOut size={18} /></button>
          </>
        )}
        {!account && !loading && <Link className="button secondary sign-in-link" to="/login">Войти</Link>}
      </div>
    </aside>
  )
}

function Community() {
  const navigate = useNavigate()
  const people = useResource<Page<User>>('/users?limit=4')
  function search(query: string) {
    navigate('/people' + (query ? '?q=' + encodeURIComponent(query) : ''))
  }
  return (
    <aside className="community" aria-label="Сообщество">
      <SearchForm onSearch={search} />
      <section className="community-panel">
        <h2>Новые участники</h2>
        <Failure error={people.error} retry={people.refresh} />
        {people.data?.items.map((user) => <UserRow user={user} key={user.id} />)}
        {people.data?.items.length === 0 && <p className="muted">Здесь появятся новые участники.</p>}
        <Link className="text-button" to="/people">Все участники</Link>
      </section>
    </aside>
  )
}

export function Layout() {
  const { account, error } = useSession()
  const isAdmin = useMatch('/admin/*') !== null
  return (
    <div className={'shell' + (isAdmin ? ' shell-admin' : '')}>
      <a className="skip-link" href="#main">К содержимому</a>
      <Sidebar />
      <main id="main" className="main-column">
        <Failure error={error} />
        <Outlet key={account?.id ?? 'guest'} />
      </main>
      {!isAdmin && <Community key={account?.id ?? 'guest'} />}
    </div>
  )
}
