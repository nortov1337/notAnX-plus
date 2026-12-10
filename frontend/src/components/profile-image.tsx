import { Camera, LoaderCircle } from 'lucide-react'
import { useRef, useState } from 'react'
import type { ChangeEvent } from 'react'
import { messageOf, upload } from '../api'
import { useSession } from '../session'
import type { Account, User } from '../types'
import { Avatar, Failure } from './common'

const imageKinds = {
  avatar: { accept: 'image/png,image/jpeg,image/webp,image/gif', limit: 2 * 1024 * 1024 },
  banner: { accept: 'image/png,image/jpeg,image/webp,image/gif', limit: 5 * 1024 * 1024 },
}

type ImageKind = keyof typeof imageKinds

function useImageChange(kind: ImageKind, onUploaded?: (account: Account) => void) {
  const { setAccount } = useSession()
  const input = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState('')

  async function change(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file || uploading) return
    if (file.size > imageKinds[kind].limit) {
      setError(`Images can be up to ${imageKinds[kind].limit / (1024 * 1024)} MB.`)
      return
    }
    setUploading(true)
    setError('')
    try {
      const updated = await upload<Account>('/me/' + kind, file)
      setAccount((current) => current?.id === updated.id
        ? { ...current, avatar_url: updated.avatar_url, banner_url: updated.banner_url }
        : current)
      onUploaded?.(updated)
    } catch (failure) {
      setError(messageOf(failure))
    } finally {
      setUploading(false)
    }
  }

  return {
    open: () => input.current?.click(),
    uploading,
    error,
    input: <input ref={input} type="file" hidden accept={imageKinds[kind].accept}
      onChange={(event) => void change(event)} />,
  }
}

type ImageUser = Pick<User, 'id' | 'display_name' | 'avatar_url' | 'banner_url'>

export function AvatarPicker({ user, size = 72, onUploaded }: {
  user: ImageUser
  size?: number
  onUploaded?: (account: Account) => void
}) {
  const image = useImageChange('avatar', onUploaded)
  return (
    <div className="avatar-picker">
      <button type="button" className="avatar-picker-button" title="Change avatar" aria-label="Change avatar"
        disabled={image.uploading} onClick={image.open}>
        <Avatar user={user} size={size} />
        <span className="avatar-picker-badge" aria-hidden="true">
          {image.uploading ? <LoaderCircle className="image-spinner" size={14} /> : <Camera size={14} />}
        </span>
      </button>
      {image.input}
      <Failure error={image.error} />
    </div>
  )
}

export function BannerPicker({ user, className = 'profile-cover', onUploaded }: {
  user: ImageUser
  className?: string
  onUploaded?: (account: Account) => void
}) {
  const image = useImageChange('banner', onUploaded)
  return (
    <div className={user.banner_url ? className + ' has-image' : className}
      style={user.banner_url ? { backgroundImage: `url("${user.banner_url}")` } : undefined}>
      <button type="button" className="banner-picker-button" disabled={image.uploading} onClick={image.open}>
        {image.uploading ? <LoaderCircle className="image-spinner" size={15} /> : <Camera size={15} />}
        {image.uploading ? 'Uploading…' : 'Change banner'}
      </button>
      {image.input}
      <Failure error={image.error} />
    </div>
  )
}
