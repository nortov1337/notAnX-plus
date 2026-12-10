import { Camera, LoaderCircle } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { ChangeEvent } from 'react'
import { messageOf, upload } from '../api'
import { useSession } from '../session'
import type { Account, User } from '../types'
import { Avatar, Failure } from './common'
import { ImageCropDialog } from './image-crop'
import type { CropOptions } from './image-crop'

const imageKinds = {
  avatar: {
    accept: 'image/png,image/jpeg,image/webp,image/gif',
    limit: 2 * 1024 * 1024,
    title: 'Crop avatar',
    crop: { shape: 'round', aspect: 1, maxWidth: 512, maxHeight: 512, type: 'image/png' },
  },
  banner: {
    accept: 'image/png,image/jpeg,image/webp,image/gif',
    limit: 5 * 1024 * 1024,
    title: 'Crop banner',
    crop: { shape: 'rect', aspect: 4, maxWidth: 1600, maxHeight: 400, type: 'image/jpeg' },
  },
} satisfies Record<string, { accept: string; limit: number; title: string; crop: CropOptions }>

type ImageKind = keyof typeof imageKinds

function useImageChange(kind: ImageKind, onUploaded?: (account: Account) => void) {
  const { setAccount } = useSession()
  const input = useRef<HTMLInputElement>(null)
  const [source, setSource] = useState<string | null>(null)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState('')
  const [saveError, setSaveError] = useState('')

  useEffect(() => () => {
    if (source) URL.revokeObjectURL(source)
  }, [source])

  function close() {
    if (source) URL.revokeObjectURL(source)
    setSource(null)
    setError('')
    setSaveError('')
  }

  function choose(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (!file.type.startsWith('image/')) {
      setError('Choose an image file.')
      return
    }
    if (file.size > imageKinds[kind].limit) {
      setError(`Images can be up to ${imageKinds[kind].limit / (1024 * 1024)} MB.`)
      return
    }
    setError('')
    setSource(URL.createObjectURL(file))
  }

  async function save(blob: Blob) {
    setUploading(true)
    setSaveError('')
    try {
      const extension = blob.type === 'image/png' ? '.png' : '.jpg'
      const updated = await upload<Account>('/me/' + kind, new File([blob], kind + extension, { type: blob.type }))
      setAccount((current) => current?.id === updated.id
        ? { ...current, avatar_url: updated.avatar_url, banner_url: updated.banner_url }
        : current)
      close()
      onUploaded?.(updated)
    } catch (failure) {
      setSaveError(messageOf(failure))
    } finally {
      setUploading(false)
    }
  }

  return {
    open: () => input.current?.click(),
    uploading,
    error,
    input: <input ref={input} type="file" hidden accept={imageKinds[kind].accept}
      onChange={(event) => void choose(event)} />,
    dialog: source && (
      <ImageCropDialog src={source} title={imageKinds[kind].title} options={imageKinds[kind].crop}
        busy={uploading} error={saveError} onCancel={close} onSave={(blob) => void save(blob)} />
    ),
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
      {image.dialog}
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
      {image.dialog}
      <Failure error={image.error} />
    </div>
  )
}
