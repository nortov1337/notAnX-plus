import { UsersRound } from 'lucide-react'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { messageOf, send } from '../../api'
import { Badges, displayDate, Empty, Failure, Loading, LoadMore, SearchForm, UserRow } from '../../components/common'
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
        <legend>Roles for @{member.username}</legend>
        {available.length === 0 && <p className="muted">You have no roles you can assign.</p>}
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
        <button className="button primary" disabled={!dirty || busy}>Save</button>
        <button type="button" className="button secondary" onClick={close} disabled={busy}>Cancel</button>
      </div>
    </form>
  )
}

export function MembersPage() {
  const [query, setQuery] = useState('')
  const [roleId, setRoleId] = useState('')
  const [editing, setEditing] = useState<number>()
  const params = new URLSearchParams({ q: query })
  if (roleId) params.set('role_id', roleId)
  const people = usePage<Member>('/admin/members?' + params)
  const roles = useResource<Role[]>('/admin/roles')
  return (
    <section className="admin-content">
      <div className="admin-heading">
        <div><h2>Members</h2><p className="muted">Assign roles to individual accounts.</p></div>
        <div className="admin-controls">
          <SearchForm onSearch={(value) => { setEditing(undefined); setQuery(value) }} />
          {roles.data && (
            <select className="admin-select" aria-label="Filter members by assigned role" value={roleId}
              onChange={(event) => { setEditing(undefined); setRoleId(event.target.value) }}>
              <option value="">All roles</option>
              {roles.data.filter((role) => !role.is_default).map((role) => <option value={role.id} key={role.id}>{role.name}</option>)}
            </select>
          )}
        </div>
      </div>
      <Failure error={people.error} retry={people.refresh} />
      <Failure error={roles.error} retry={roles.refresh} />
      {people.loading && !people.data && <Loading />}
      {people.data?.items.length === 0 && <Empty icon={<UsersRound size={26} />} title="No members found" />}
      <div className="member-list">
        {people.data?.items.map((member) => (
          <div className="member-card" key={member.id}>
            <div className="member-row">
              <div>
                <UserRow user={member} /><Badges user={member} />
                <p className="member-joined muted">Joined <time dateTime={member.created_at}>{displayDate(member.created_at)}</time></p>
              </div>
              {member.can_manage && roles.data && (
                <button className="button secondary" aria-expanded={editing === member.id} onClick={() => setEditing(editing === member.id ? undefined : member.id)}>
                  Edit roles
                </button>
              )}
            </div>
            {editing === member.id && roles.data && (
              <MemberEditor member={member} roles={roles.data} close={() => setEditing(undefined)} save={(updated) => {
                if (roleId && !updated.roles.some((role) => String(role.id) === roleId)) {
                  people.update((page) => ({ ...page, items: page.items.filter((item) => item.id !== updated.id) }))
                  people.refresh()
                } else {
                  people.update((page) => ({ ...page, items: page.items.map((item) => item.id === updated.id ? updated : item) }))
                }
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
