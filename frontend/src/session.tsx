import { createContext, useContext, useEffect, useState } from 'react'
import type { Dispatch, ReactNode, SetStateAction } from 'react'
import { api, ApiError, messageOf, send } from './api'
import type { Account } from './types'

interface Session {
  account: Account | null
  loading: boolean
  error: string
  setAccount: Dispatch<SetStateAction<Account | null>>
  refresh: () => Promise<void>
  logout: () => Promise<void>
}

const SessionContext = createContext<Session | null>(null)

async function readAccount(signal?: AbortSignal) {
  try {
    return await api<Account>('/me', { signal })
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return null
    throw error
  }
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [account, setAccount] = useState<Account | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    readAccount(controller.signal).then(
      (data) => { if (!controller.signal.aborted) setAccount(data) },
      (failure) => { if (!controller.signal.aborted) setError(messageOf(failure)) },
    ).finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [])

  async function refresh() {
    setError('')
    setAccount(await readAccount())
  }

  async function logout() {
    setError('')
    try {
      await send('/auth/logout', 'POST')
      setAccount(null)
    } catch (failure) {
      setError(messageOf(failure))
    }
  }

  return (
    <SessionContext.Provider value={{ account, error, loading, setAccount, refresh, logout }}>
      {children}
    </SessionContext.Provider>
  )
}

export function useSession() {
  const session = useContext(SessionContext)
  if (!session) throw new Error('SessionProvider is missing')
  return session
}
