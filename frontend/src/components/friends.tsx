import { UserCheck, UserPlus, X } from 'lucide-react'
import { useState } from 'react'
import { messageOf, send } from '../api'
import { useResource } from '../resources'
import { useSession } from '../session'
import type { Profile, User } from '../types'
import { Failure, UserRow } from './common'

export function FriendButton({ profile, onChange }: {
  profile: Profile
  onChange: (profile: Profile) => void
}) {
  const path = '/users/' + encodeURIComponent(profile.username)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [confirmRemove, setConfirmRemove] = useState(false)
  const state = profile.friend_state

  async function mutate(method: 'PUT' | 'DELETE') {
    if (pending) return
    setPending(true)
    setError('')
    try {
      onChange(await send<Profile>(path + '/friend', method))
      setConfirmRemove(false)
    } catch (failure) {
      setError(messageOf(failure))
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="friend-control">
      <div className="friend-buttons">
        {state === 'friends' && (confirmRemove ? (
          <>
            <button type="button" className="button danger" disabled={pending} onClick={() => void mutate('DELETE')}>
              {pending ? 'Removing…' : 'Remove'}
            </button>
            <button type="button" className="text-button" disabled={pending} onClick={() => setConfirmRemove(false)}>
              Cancel
            </button>
          </>
        ) : (
          <button type="button" className="button secondary" disabled={pending}
            title={'Remove @' + profile.username + ' from friends'}
            onClick={() => setConfirmRemove(true)}>
            <UserCheck size={16} /> Friends
          </button>
        ))}
        {state === 'outgoing' && (
          <button type="button" className="button secondary" disabled={pending}
            title="Cancel friend request" onClick={() => void mutate('DELETE')}>
            <UserCheck size={16} /> Request sent
          </button>
        )}
        {state === 'incoming' && (
          <>
            <button type="button" className="button primary" disabled={pending} onClick={() => void mutate('PUT')}>
              <UserPlus size={16} /> {pending ? 'Accepting…' : 'Accept request'}
            </button>
            <button type="button" className="button danger" disabled={pending} onClick={() => void mutate('DELETE')}>
              <X size={16} /> Decline
            </button>
          </>
        )}
        {state === 'none' && (
          <button type="button" className={profile.can_send_friend_request ? 'button primary' : 'button secondary'}
            disabled={pending || !profile.can_send_friend_request}
            title={profile.can_send_friend_request ? undefined : 'This member does not accept friend requests from you'}
            onClick={() => void mutate('PUT')}>
            <UserPlus size={16} /> {pending ? 'Sending…' : 'Add friend'}
          </button>
        )}
      </div>
      <Failure error={error} />
    </div>
  )
}

export function FriendRequests({ onChange }: { onChange: () => void }) {
  const { refresh } = useSession()
  const requests = useResource<User[]>('/me/friend-requests')
  const [pending, setPending] = useState('')
  const [error, setError] = useState('')

  async function respond(user: User, method: 'PUT' | 'DELETE') {
    if (pending) return
    setPending(user.username)
    setError('')
    try {
      await send('/users/' + encodeURIComponent(user.username) + '/friend', method)
      requests.update((rows) => rows.filter((row) => row.id !== user.id))
      await refresh()
      onChange()
    } catch (failure) {
      setError(messageOf(failure))
    } finally {
      setPending('')
    }
  }

  if (requests.loading && !requests.data) return null
  if (requests.error) return <Failure error={requests.error} retry={requests.refresh} />
  if (!requests.data?.length) return null

  return (
    <section className="friend-requests" aria-labelledby="friend-requests-heading">
      <div className="header-inline">
        <h2 id="friend-requests-heading">Friend requests</h2>
        <span className="muted">{requests.data.length}</span>
      </div>
      {requests.data.map((user) => (
        <div className="friend-request-row" key={user.id}>
          <UserRow user={user} />
          <button type="button" className="button primary" disabled={pending !== ''}
            onClick={() => void respond(user, 'PUT')}>
            <UserCheck size={16} /> {pending === user.username ? 'Accepting…' : 'Accept'}
          </button>
          <button type="button" className="icon-button" aria-label={'Decline friend request from @' + user.username}
            title="Decline" disabled={pending !== ''} onClick={() => void respond(user, 'DELETE')}>
            <X size={17} />
          </button>
        </div>
      ))}
      <Failure error={error} />
    </section>
  )
}