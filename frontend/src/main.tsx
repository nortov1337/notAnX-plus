import { Compass } from 'lucide-react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Link, Route, Routes } from 'react-router'
import { Empty } from './components/common'
import { Layout } from './components/layout'
import { AdminFrame, AdminGuard, AdminHome, ModerationPage } from './pages/admin'
import { MembersPage } from './pages/admin/members'
import { RolesPage } from './pages/admin/roles'
import { AuthPage } from './pages/auth'
import { Feed, People, Profile, Thread } from './pages/social'
import { SessionProvider } from './session'
import './styles/base.css'
import './styles/social.css'
import './styles/admin.css'

createRoot(document.getElementById('root')!).render(
  <BrowserRouter>
    <SessionProvider>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<Feed />} />
          <Route path="posts/:id" element={<Thread />} />
          <Route path="people" element={<People />} />
          <Route path="u/:username" element={<Profile />} />
          <Route path="login" element={<AuthPage key="login" />} />
          <Route path="register" element={<AuthPage key="register" register />} />
          <Route path="admin" element={<AdminFrame />}>
            <Route index element={<AdminHome />} />
            <Route element={<AdminGuard permission="manage_roles" />}>
              <Route path="roles" element={<RolesPage />} />
            </Route>
            <Route element={<AdminGuard permission="manage_members" />}>
              <Route path="members" element={<MembersPage />} />
            </Route>
            <Route element={<AdminGuard permission="moderate_posts" />}>
              <Route path="posts" element={<ModerationPage />} />
            </Route>
          </Route>
          <Route path="*" element={
            <Empty icon={<Compass size={26} />} title="Страница не найдена">
              <Link className="text-button" to="/">К ленте</Link>
            </Empty>
          } />
        </Route>
      </Routes>
    </SessionProvider>
  </BrowserRouter>,
)
