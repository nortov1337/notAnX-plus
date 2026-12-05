import type { Permission } from '../../types'

interface PermissionGroup {
  name: string
  options: { id: Permission; label: string; description: string }[]
}

export const permissionGroups: PermissionGroup[] = [
  {
    name: 'Публикации',
    options: [
      { id: 'publish', label: 'Писать посты', description: 'Создавать публикации в ленте.' },
      { id: 'reply', label: 'Отвечать', description: 'Участвовать в обсуждениях.' },
      { id: 'like', label: 'Ставить отметки', description: 'Добавлять и убирать свои отметки «Нравится».' },
    ],
  },
  {
    name: 'Управление',
    options: [
      { id: 'moderate_posts', label: 'Модерировать публикации', description: 'Удалять посты и ответы участников ниже по иерархии.' },
      { id: 'manage_members', label: 'Назначать роли', description: 'Менять роли участников ниже по иерархии.' },
      { id: 'manage_roles', label: 'Управлять ролями', description: 'Создавать роли и настраивать роли ниже своей.' },
    ],
  },
]
