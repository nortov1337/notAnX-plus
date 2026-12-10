export type Permission =
  | 'publish' | 'reply' | 'like'
  | 'moderate_posts' | 'manage_members' | 'manage_roles' | 'view_analytics' | 'view_audit_log'
  | 'review_reports' | 'view_visitor_info'

export interface RoleBadge {
  id: number
  name: string
  color: string
  position: number
  is_owner: boolean
}

export interface User {
  id: number
  username: string
  display_name: string
  bio: string
  avatar_url: string | null
  banner_url: string | null
  is_owner: boolean
  created_at: string
  roles: RoleBadge[]
}

export interface Account extends User {
  permissions: Permission[]
  can_access_admin: boolean
}

export interface Profile extends User {
  followers: number
  following: number
  is_following: boolean
}

export interface LoginSession {
  id: string
  user_agent: string | null
  current: boolean
  created_at: string
  expires_at: string
}

export interface PostSummary {
  id: number
  author: User
  text: string | null
  parent_id: number | null
  created_at: string
  likes: number
  replies: number
  reply_limit_reached: boolean
  liked: boolean
  can_delete: boolean
  attachments: { id: number; name: string }[]
}

export interface Post extends PostSummary {
  top_reply: PostSummary | null
}

export interface Page<T> {
  items: T[]
  next_cursor: number | null
}

export interface Role extends RoleBadge {
  permissions: Permission[]
  is_default: boolean
  can_edit: boolean
  can_delete: boolean
  can_reorder: boolean
}

export interface RoleDetails {
  name: string
  color: string
  permissions: Permission[]
}

export interface Member extends User {
  can_manage: boolean
  editable_role_ids: number[]
}
