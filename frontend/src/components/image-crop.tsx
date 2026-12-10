import { LoaderCircle, X } from 'lucide-react'
import { useEffect, useId, useState } from 'react'
import { createPortal } from 'react-dom'
import Cropper from 'react-easy-crop'
import type { Area, Point } from 'react-easy-crop'
import { Failure } from './common'

export interface CropOptions {
  shape: 'round' | 'rect'
  aspect: number
  maxWidth: number
  maxHeight: number
  type: 'image/png' | 'image/jpeg'
}

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('Could not read this image.'))
    image.src = src
  })
}

async function cropImage(src: string, crop: Area, options: CropOptions) {
  const image = await loadImage(src)
  const scale = Math.min(1, options.maxWidth / crop.width, options.maxHeight / crop.height)
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(crop.width * scale))
  canvas.height = Math.max(1, Math.round(crop.height * scale))
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Could not prepare this image.')
  context.imageSmoothingQuality = 'high'
  context.drawImage(image, crop.x, crop.y, crop.width, crop.height, 0, 0, canvas.width, canvas.height)
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => blob ? resolve(blob) : reject(new Error('Could not prepare this image.')),
      options.type,
      0.9,
    )
  })
}

export function ImageCropDialog({ src, title, options, busy, error, onCancel, onSave }: {
  src: string
  title: string
  options: CropOptions
  busy: boolean
  error: string
  onCancel: () => void
  onSave: (blob: Blob) => void
}) {
  const [crop, setCrop] = useState<Point>({ x: 0, y: 0 })
  const [zoom, setZoom] = useState(1)
  const [pixels, setPixels] = useState<Area | null>(null)
  const [preparing, setPreparing] = useState(false)
  const [localError, setLocalError] = useState('')
  const titleId = useId()
  const working = busy || preparing

  useEffect(() => {
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = previous }
  }, [])

  useEffect(() => {
    function dismiss(event: KeyboardEvent) {
      if (event.key === 'Escape' && !working) onCancel()
    }
    document.addEventListener('keydown', dismiss)
    return () => document.removeEventListener('keydown', dismiss)
  }, [working, onCancel])

  async function save() {
    if (!pixels || working) return
    setPreparing(true)
    setLocalError('')
    try {
      onSave(await cropImage(src, pixels, options))
    } catch (failure) {
      setLocalError(failure instanceof Error ? failure.message : 'Could not prepare this image.')
    } finally {
      setPreparing(false)
    }
  }

  return createPortal(
    <div className="crop-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget && !working) onCancel()
    }}>
      <div className="crop-dialog" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="crop-head">
          <h2 id={titleId}>{title}</h2>
          <button type="button" className="icon-button" aria-label="Close" disabled={working} onClick={onCancel}>
            <X size={19} />
          </button>
        </div>
        <div className="crop-stage">
          <Cropper
            image={src}
            crop={crop}
            zoom={zoom}
            aspect={options.aspect}
            cropShape={options.shape}
            showGrid={options.shape === 'rect'}
            onCropChange={setCrop}
            onZoomChange={setZoom}
            onCropComplete={(_area, areaPixels) => setPixels(areaPixels)}
            minZoom={1}
            maxZoom={4}
          />
        </div>
        <label className="crop-zoom">Zoom
          <input type="range" min={1} max={4} step={0.01} value={zoom} disabled={working}
            onChange={(event) => setZoom(Number(event.target.value))} />
        </label>
        <Failure error={localError || error} />
        <div className="crop-actions">
          <button type="button" className="button secondary" autoFocus disabled={working} onClick={onCancel}>Cancel</button>
          <button type="button" className="button primary" disabled={working || !pixels} onClick={() => void save()}>
            {working ? <><LoaderCircle className="image-spinner" size={16} />Saving…</> : 'Save'}
          </button>
        </div>
        <p className="crop-hint muted">Drag to move · Scroll or pinch to zoom</p>
      </div>
    </div>,
    document.body,
  )
}
