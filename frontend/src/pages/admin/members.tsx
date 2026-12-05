import { UsersRound } from 'lucide-react'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { messageOf, send } from '../../api'
import { Badges, Empty, Failure, Loading, LoadMore, SearchForm, UserRow } from '../../components/common'
import { usePage, useResource } from '../../resources'
import type { Member, Role } from '../../types'

function MemberEditor({ member, roles, save, close }: {
  member: Member
  roles: Role[]
  save: (member: Member) => void
  close: () => void
}) {
  const [roleIds, setRoleIds] = useState(member.roles.map((role) => role.id))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const dirty = roleIds.length !== member.roles.length || member.roles.some((role) => !roleIds.includes(role.id))
  const available = roles.filter((role) => member.editable_role_ids.includes(role.id) || roleIds.includes(role.id))

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!dirty || busy) return
    setBusy(true)
    setError('')
    try {
      save(await send<Member>('/admin/members/' + member.id + '/roles', 'PUT', { role_ids: roleIds }))
    } catch (failure) {
      setError(messageOf(failure))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="member-editor" onSubmit={submit}>
      <fieldset className="permissions">
        <legend>Роли @{member.username}</legend>
        {available.length === 0 && <p className="muted">Нет ролей, которые вы можете назначить.</p>}
        {available.map((role) => (
          <label key={role.id} className="permission">
            <span className="member-role-label"><i style={{ backgroundColor: role.color }} />{role.name}</span>
            <input
              type="checkbox"
              role="switch"
              checked={roleIds.includes(role.id)}
              disabled={busy || !member.editable_role_ids.includes(role.id)}
              onChange={(event) => {
                const checked = event.target.checked
                setRoleIds((ids) => checked ? [...ids, role.id] : ids.filter((id) => id !== role.id))
              }}
            />
          </label>
        ))}
      </fieldset>
      <Failure error={error} />
      <div className="form-actions">
        <button className="button primary" disabled={!dirty || busy}>Сохранить</button>
        <button type="button" className="button secondary" onClick={close} disabled={busy}>Отмена</button>
      </div>
    </form>
  )
}

export function MembersPage() {
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState<number>()
  const people = usePage<Member>('/admin/members?q=' + encodeURIComponent(query))
  const roles = useResource<Role[]>('/admin/roles')
  return (
    <section className="admin-content">
      <div className="admin-heading">
        <div><h2>Участники</h2><p className="muted">Назначайте роли отдельным аккаунтам.</p></div>
        <SearchForm onSearch={(value) => { setEditing(undefined); setQuery(value) }} />
      </div>
      <Failure error={people.error} retry={people.refresh} />
      <Failure error={roles.error} retry={roles.refresh} />
      {people.loading && !people.data && <Loading />}
      {people.data?.items.length === 0 && <Empty icon={<UsersRound size={26} />} title="Участники не найдены" />}
      <div className="member-list">
        {people.data?.items.map((member) => (
          <div className="member-card" key={member.id}>
            <div className="member-row">
              <div><UserRow user={member} /><Badges user={member} /></div>
              {member.can_manage && roles.data && (
                <button className="button secondary" aria-expanded={editing === member.id} onClick={() => setEditing(editing === member.id ? undefined : member.id)}>
                  Изменить роли
                </button>
              )}
            </div>
            {editing === member.id && roles.data && (
              <MemberEditor member={member} roles={roles.data} close={() => setEditing(undefined)} save={(updated) => {
                people.update((page) => ({ ...page, items: page.items.map((item) => item.id === updated.id ? updated : item) }))
                setEditing(undefined)
              }} />
            )}
          </div>
        ))}
      </div>
      {people.data?.next_cursor != null && <LoadMore busy={people.loadingMore} error={people.moreError} load={people.loadMore} />}
    </section>
  )
}
