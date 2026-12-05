import { Grip, LockKeyhole, Plus, Shield } from 'lucide-react'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { messageOf, send } from '../../api'
import { Empty, Failure, Loading } from '../../components/common'
import { useResource } from '../../resources'
import { useSession } from '../../session'
import type { Permission, Role, RoleDetails } from '../../types'
import { permissionGroups } from './permissions'

function RoleEditor({ role, onSave, onDelete, onCancel }: {
  role?: Role
  onSave: (role: Role) => void
  onDelete: (id: number) => void
  onCancel: () => void
}) {
  const { account } = useSession()
  const [name, setName] = useState(role?.name ?? '')
  const [color, setColor] = useState(role?.color ?? '#8aaad7')
  const [permissions, setPermissions] = useState<Permission[]>(role?.permissions ?? [])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const canEdit = !role || role.can_edit
  const dirty = !role || name !== role.name || color !== role.color
    || permissions.length !== role.permissions.length
    || permissions.some((permission) => !role.permissions.includes(permission))
  const canSavePermissions = permissions.every((permission) =>
    account?.permissions.includes(permission) || role?.permissions.includes(permission),
  )

  async function run(action: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (failure) {
      setError(messageOf(failure))
    } finally {
      setBusy(false)
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!canEdit || !dirty || !name.trim() || !canSavePermissions) return
    const details: RoleDetails = { name, color, permissions }
    void run(async () => {
      const saved = await send<Role>(role ? '/admin/roles/' + role.id : '/admin/roles', role ? 'PATCH' : 'POST', details)
      setName(saved.name)
      setColor(saved.color)
      setPermissions(saved.permissions)
      onSave(saved)
    })
  }

  function toggle(id: Permission) {
    setPermissions((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id])
  }

  return (
    <form className="role-editor fields" onSubmit={submit}>
      <div>
        <h2>{role?.name ?? 'New role'}</h2>
        {!canEdit && (
          <p className="muted locked-note">
            <LockKeyhole size={15} />
            {role?.is_owner ? 'Owner has all permissions and is assigned from the command line.' : 'This role is read-only.'}
          </p>
        )}
        {role?.is_default && <p className="muted">Every member inherits these permissions. Only the owner can edit this role.</p>}
      </div>
      <section className="role-properties">
        <label>Name
          <input required maxLength={32} value={name} disabled={!canEdit || role?.is_default || busy} onChange={(event) => setName(event.target.value)} />
        </label>
        <label>Color
          <span className="color-field">
            <input type="color" value={color} disabled={!canEdit || busy} onChange={(event) => setColor(event.target.value)} />
            <span className="muted" aria-hidden="true">{color}</span>
          </span>
        </label>
      </section>
      {permissionGroups.map((group) => (
        <fieldset className="permissions" key={group.name}>
          <legend>{group.name}</legend>
          {group.options.map((option) => {
            const checked = permissions.includes(option.id)
            const grantable = account?.permissions.includes(option.id) || role?.permissions.includes(option.id)
            return (
              <label className="permission" key={option.id}>
                <span><strong>{option.label}</strong><small>{option.description}</small></span>
                <input
                  type="checkbox"
                  role="switch"
                  aria-label={option.label}
                  checked={checked}
                  disabled={busy || !canEdit || (!checked && !grantable)}
                  onChange={() => toggle(option.id)}
                />
              </label>
            )
          })}
        </fieldset>
      ))}
      <Failure error={error} />
      {canEdit && !canSavePermissions && <p className="muted">You can only add permissions you already have.</p>}
      {canEdit && (
        <div className="form-actions role-actions">
          <button className="button primary" disabled={!dirty || busy || !name.trim() || !canSavePermissions}>
            {busy ? 'Please wait…' : role ? 'Save' : 'Create role'}
          </button>
          {!role && <button type="button" className="button secondary" onClick={onCancel}>Cancel</button>}
          {role?.can_delete && (
            <button
              type="button" className="button secondary danger-outline" disabled={busy}
              aria-expanded={confirmDelete} onClick={() => setConfirmDelete(!confirmDelete)}
            >Delete role</button>
          )}
        </div>
      )}
      {confirmDelete && role && (
        <div className="confirmation">
          <span>This role will be removed from all members.</span>
          <button className="button danger" type="button" disabled={busy} onClick={() => run(async () => {
            await send('/admin/roles/' + role.id, 'DELETE')
            onDelete(role.id)
          })}>Confirm deletion</button>
          <button className="text-button" type="button" onClick={() => setConfirmDelete(false)}>Cancel</button>
        </div>
      )}
    </form>
  )
}

export function RolesPage() {
  const { account } = useSession()
  const roles = useResource<Role[]>('/admin/roles')
  const [selected, setSelected] = useState<number | 'new'>()
  const [orderBusy, setOrderBusy] = useState(false)
  const [orderError, setOrderError] = useState('')
  const canManage = account?.permissions.includes('manage_roles')
  const active = roles.data?.find((role) => role.id === selected) ?? roles.data?.[0]
  const movable = roles.data?.filter((role) => role.can_reorder) ?? []

  async function move(role: Role, offset: -1 | 1) {
    const from = movable.findIndex((item) => item.id === role.id)
    const to = from + offset
    if (orderBusy || from < 0 || to < 0 || to >= movable.length) return
    const order = movable.map((item) => item.id)
    order[from] = movable[to].id
    order[to] = role.id
    setOrderError('')
    setOrderBusy(true)
    try {
      await send('/admin/roles/order', 'PUT', { role_ids: order })
      const positions = new Map(order.map((id, index) => [id, movable[index].position]))
      roles.update((current) => current.map((item) => ({
        ...item, position: positions.get(item.id) ?? item.position,
      })).sort((a, b) => b.position - a.position))
    } catch (failure) {
      setOrderError(messageOf(failure))
      roles.refresh()
    } finally {
      setOrderBusy(false)
    }
  }

  return (
    <section className="admin-content">
      <div className="admin-heading">
        <div><h2>Roles</h2><p className="muted">Role order determines which members you can manage.</p></div>
        {canManage && <button className="button primary" onClick={() => setSelected('new')}><Plus size={17} /> New role</button>}
      </div>
      <Failure error={roles.error} retry={roles.refresh} />
      <Failure error={orderError} />
      {roles.loading && !roles.data && <Loading />}
      {roles.data && (
        <div className="role-layout">
          <div className="role-list" aria-label="Role hierarchy">
            {roles.data.map((role) => {
              const index = movable.findIndex((item) => item.id === role.id)
              const current = selected !== 'new' && active?.id === role.id
              return (
                <div className={'role-row' + (current ? ' current' : '')} key={role.id}>
                  <button className="role-select" aria-pressed={current} onClick={() => setSelected(role.id)}>
                    <Shield style={{ color: role.color }} size={17} /><span>{role.name}</span>
                  </button>
                  {role.can_reorder && (
                    <div className="role-order">
                      <button title="Move up" aria-label={role.name + ': move up'} disabled={orderBusy || roles.loading || index <= 0} onClick={() => move(role, -1)}>Move up</button>
                      <button title="Move down" aria-label={role.name + ': move down'} disabled={orderBusy || roles.loading || index >= movable.length - 1} onClick={() => move(role, 1)}>Move down</button>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
          {(selected === 'new' || active) && (
            <RoleEditor
              key={selected === 'new' ? 'new' : active?.id}
              role={selected === 'new' ? undefined : active}
              onSave={(saved) => { setSelected(saved.id); roles.refresh() }}
              onDelete={(id) => {
                roles.update((current) => current.filter((item) => item.id !== id))
                setSelected(undefined)
                roles.refresh()
              }}
              onCancel={() => setSelected(undefined)}
            />
          )}
          {selected !== 'new' && !active && <Empty icon={<Grip size={24} />} title="No roles yet" />}
        </div>
      )}
    </section>
  )
}
