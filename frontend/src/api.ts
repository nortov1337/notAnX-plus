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
      headers: options.body ? { 'Content-Type': 'application/json', ...options.headers } : options.headers,
    })
  } catch (error) {
    if (options.signal?.aborted) throw error
    throw new ApiError(0, 'Нет связи с сервером. Попробуйте ещё раз.')
  }
  if (response.status === 204) return undefined as T
  const body = await response.json().catch(() => null)
  if (!response.ok) {
    const detail = body?.detail
    const message = typeof detail === 'string' ? detail : 'Проверьте данные и попробуйте ещё раз.'
    throw new ApiError(response.status, response.status >= 500 ? 'На сервере произошла ошибка.' : message)
  }
  return body as T
}

export function send<T>(path: string, method: string, data?: unknown) {
  return api<T>(path, { method, body: data === undefined ? undefined : JSON.stringify(data) })
}

export function messageOf(error: unknown) {
  return error instanceof Error ? error.message : 'Не удалось выполнить действие.'
}
