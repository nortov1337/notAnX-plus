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

export type PrivacyChoice = 'everyone' | 'friends_of_friends' | 'nobody'
export type FriendState = 'none' | 'outgoing' | 'incoming' | 'friends'

export interface Account extends User {
  permissions: Permission[]
  can_access_admin: boolean
  dm_privacy: PrivacyChoice
  friend_request_privacy: PrivacyChoice
  friend_requests: number
}

export interface Profile extends User {
  followers: number
  following: number
  is_following: boolean
  friends: number
  friend_state: FriendState
  can_send_friend_request: boolean
  can_message: boolean
}

export interface Message {
  id: number
  text: string
  created_at: string
  mine: boolean
}

export interface Conversation {
  user: User
  messages: Message[]
  can_send: boolean
  has_more: boolean
}

export interface ConversationSummary {
  user: User
  last_message: string
  last_message_at: string
  last_from_me: boolean
  unread: number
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
  saved: boolean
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
