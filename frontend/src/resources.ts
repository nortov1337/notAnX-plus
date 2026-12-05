import { useEffect, useState } from 'react'
import { api, messageOf } from './api'
import type { Page } from './types'

interface Resource<T> {
  path: string
  data?: T
  error?: string
  loading: boolean
}

export function useResource<T>(path: string, enabled = true) {
  const [state, setState] = useState<Resource<T>>({ path, loading: true })
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    setState((previous) => ({ path, data: previous.path === path ? previous.data : undefined, loading: true }))
    api<T>(path, { signal: controller.signal }).then(
      (data) => {
        if (!controller.signal.aborted) setState({ path, data, loading: false })
      },
      (error) => {
        if (!controller.signal.aborted) setState({ path, error: messageOf(error), loading: false })
      },
    )
    return () => controller.abort()
  }, [path, revision, enabled])

  function update(change: (data: T) => T) {
    setState((current) => (
      current.path === path && current.data !== undefined
        ? { ...current, data: change(current.data) }
        : current
    ))
  }

  const current = state.path === path ? state : { path, loading: true }
  return { ...current, update, refresh: () => setRevision((value) => value + 1) }
}

export function usePage<T extends { id: number }>(path: string, enabled = true) {
  const resource = useResource<Page<T>>(path, enabled)
  const [morePath, setMorePath] = useState<string>()
  const [moreError, setMoreError] = useState<{ path: string; message: string }>()

  async function loadMore() {
    const cursor = resource.data?.next_cursor
    if (cursor == null || morePath === path) return
    setMorePath(path)
    setMoreError(undefined)
    const separator = path.includes('?') ? '&' : '?'
    try {
      const next = await api<Page<T>>(path + separator + 'before=' + cursor)
      resource.update((current) => {
        if (current.next_cursor !== cursor) return current
        const known = new Set(current.items.map((item) => item.id))
        return { ...next, items: [...current.items, ...next.items.filter((item) => !known.has(item.id))] }
      })
    } catch (error) {
      setMoreError({ path, message: messageOf(error) })
    } finally {
      setMorePath((active) => active === path ? undefined : active)
    }
  }

  return {
    ...resource,
    moreError: moreError?.path === path ? moreError.message : undefined,
    loadMore,
    loadingMore: morePath === path,
  }
}
