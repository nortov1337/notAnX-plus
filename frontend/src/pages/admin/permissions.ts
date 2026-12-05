import type { Permission } from '../../types'

interface PermissionGroup {
  name: string
  options: { id: Permission; label: string; description: string }[]
}

export const permissionGroups: PermissionGroup[] = [
  {
    name: 'Posts',
    options: [
      { id: 'publish', label: 'Write posts', description: 'Create posts in the feed.' },
      { id: 'reply', label: 'Reply', description: 'Take part in discussions.' },
      { id: 'like', label: 'Like posts', description: 'Add or remove your likes.' },
    ],
  },
  {
    name: 'Admin',
    options: [
      { id: 'moderate_posts', label: 'Moderate posts', description: 'Delete posts and replies from members below you in the role hierarchy.' },
      { id: 'review_reports', label: 'Review reports', description: 'Open the report queue and dismiss reports about members below you in the role hierarchy.' },
      { id: 'manage_members', label: 'Assign roles', description: 'Change roles for members below you in the role hierarchy.' },
      { id: 'manage_roles', label: 'Manage roles', description: 'Create roles and configure roles below your own.' },
      { id: 'view_analytics', label: 'View analytics', description: 'See community totals, activity charts, and CSV exports.' },
      { id: 'view_audit_log', label: 'View audit log', description: 'Read the history of administrative changes.' },
      { id: 'view_visitor_info', label: 'View visitor info', description: 'See visitor IP addresses, request details, and associated accounts.' },
    ],
  },
]
