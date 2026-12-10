import { Compass } from 'lucide-react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Link, Route, Routes } from 'react-router'
import { Empty } from './components/common'
import { Layout } from './components/layout'
import { AdminFrame, AdminGuard, AdminHome } from './pages/admin'
import { AuditPage } from './pages/admin/audit'
import { InfoPage } from './pages/admin/info'
import { MembersPage } from './pages/admin/members'
import { ModerationPage } from './pages/admin/moderation'
import { OverviewPage } from './pages/admin/overview'
import { ReportsPage } from './pages/admin/reports'
import { RolesPage } from './pages/admin/roles'
import { AuthPage } from './pages/auth'
import { Bookmarks } from './pages/bookmarks'
import { Messages } from './pages/messages'
import { SettingsPage } from './pages/settings'
import { Feed, Profile, Thread } from './pages/social'
import { initializeTheme } from './preferences'
import { SessionProvider } from './session'
import './styles/base.css'
import './styles/social.css'
import './styles/messages.css'
import './styles/admin.css'
import './styles/settings.css'

initializeTheme()

createRoot(document.getElementById('root')!).render(
  <BrowserRouter>
    <SessionProvider>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<Feed />} />
          <Route path="following" element={<Feed following />} />
          <Route path="bookmarks" element={<Bookmarks />} />
          <Route path="messages" element={<Messages />} />
          <Route path="messages/:username" element={<Messages />} />
          <Route path="posts/:id" element={<Thread />} />
          <Route path="u/:username" element={<Profile />} />
          <Route path="settings" element={<SettingsPage />} />
          <Route path="login" element={<AuthPage key="login" />} />
          <Route path="register" element={<AuthPage key="register" register />} />
          <Route path="admin" element={<AdminFrame />}>
            <Route index element={<AdminHome />} />
            <Route element={<AdminGuard permission="view_analytics" />}>
              <Route path="overview" element={<OverviewPage />} />
            </Route>
            <Route element={<AdminGuard permission="view_audit_log" />}>
              <Route path="audit" element={<AuditPage />} />
            </Route>
            <Route element={<AdminGuard permission="view_visitor_info" />}>
              <Route path="info" element={<InfoPage />} />
            </Route>
            <Route element={<AdminGuard permission="manage_roles" />}>
              <Route path="roles" element={<RolesPage />} />
            </Route>
            <Route element={<AdminGuard permission="manage_members" />}>
              <Route path="members" element={<MembersPage />} />
            </Route>
            <Route element={<AdminGuard permission="moderate_posts" />}>
              <Route path="posts" element={<ModerationPage />} />
            </Route>
            <Route element={<AdminGuard permission="review_reports" />}>
              <Route path="reports" element={<ReportsPage />} />
            </Route>
          </Route>
          <Route path="*" element={
            <Empty icon={<Compass size={26} />} title="Page not found">
              <Link className="text-button" to="/">Back to feed</Link>
            </Empty>
          } />
        </Route>
      </Routes>
    </SessionProvider>
  </BrowserRouter>,
)
