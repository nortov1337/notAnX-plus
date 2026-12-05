export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message)
  }
}

export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  let response: Response
  try {
    response = await fetch('/api' + path, {
      ...options,
      headers: typeof options.body === 'string'
        ? { 'Content-Type': 'application/json', ...options.headers }
        : options.headers,
    })
  } catch (error) {
    if (options.signal?.aborted) throw error
    throw new ApiError(0, 'Can\'t reach the server. Try again.')
  }
  if (response.status === 204) return undefined as T
  const body = await response.json().catch(() => null)
  if (!response.ok) {
    const detail = body?.detail
    const message = typeof detail === 'string' ? detail : 'Check your input and try again.'
    throw new ApiError(response.status, response.status >= 500 ? 'Something went wrong on the server.' : message)
  }
  return body as T
}

export function send<T>(path: string, method: string, data?: unknown) {
  return api<T>(path, { method, body: data === undefined ? undefined : JSON.stringify(data) })
}

export function messageOf(error: unknown) {
  return error instanceof Error ? error.message : 'Something went wrong.'
}
