import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router'
import { messageOf, send } from '../api'
import { Failure, Loading } from '../components/common'
import { useSession } from '../session'
import type { Account } from '../types'

export function AuthPage({ register = false }: { register?: boolean }) {
  const { account, loading, setAccount } = useSession()
  const location = useLocation()
  const navigate = useNavigate()
  const [username, setUsername] = useState('')
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const from = location.state?.from
  const destination = typeof from === 'string' && from.startsWith('/') && !from.startsWith('//') ? from : '/'

  if (loading) return <Loading />
  if (account) return <Navigate to={destination} replace />

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const data = { username, password, ...(register ? { display_name: name.trim() } : {}) }
      const result = await send<Account>(register ? '/auth/register' : '/auth/login', 'POST', data)
      setAccount(result)
      navigate(destination, { replace: true })
    } catch (failure) {
      setError(messageOf(failure))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-panel">
        <h1>{register ? 'Создать аккаунт' : 'Вход в аккаунт'}</h1>
        <form className="fields" onSubmit={submit}>
          {register && (
            <label>Отображаемое имя
              <input required maxLength={48} autoComplete="nickname" value={name} onChange={(event) => setName(event.target.value)} />
            </label>
          )}
          <div className="field">
            <label htmlFor="auth-handle">Имя пользователя</label>
            <input
              id="auth-handle"
              required
              maxLength={24}
              pattern="[a-zA-Z0-9_]{3,24}"
              title="От 3 до 24 латинских букв, цифр или знаков подчёркивания"
              autoComplete="username"
              autoCapitalize="none"
              aria-describedby={register ? 'auth-handle-help' : undefined}
              value={username}
              onChange={(event) => setUsername(event.target.value)}
            />
            {register && <small id="auth-handle-help">3–24 латинских буквы, цифры или знак подчёркивания.</small>}
          </div>
          <div className="field">
            <label htmlFor="auth-password">Пароль</label>
            <input
              id="auth-password"
              required
              minLength={register ? 10 : 1}
              maxLength={128}
              type="password"
              autoComplete={register ? 'new-password' : 'current-password'}
              aria-describedby={register ? 'auth-password-help' : undefined}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
            {register && <small id="auth-password-help">Минимум 10 символов.</small>}
          </div>
          <Failure error={error} />
          <button className="button primary" disabled={busy || (register && !name.trim())}>
            {busy ? 'Подождите…' : register ? 'Зарегистрироваться' : 'Войти'}
          </button>
        </form>
        <p className="auth-switch">
          {register ? 'Уже есть аккаунт? ' : 'Ещё нет аккаунта? '}
          <Link className="text-button" to={register ? '/login' : '/register'} state={location.state}>
            {register ? 'Войти' : 'Зарегистрироваться'}
          </Link>
        </p>
      </div>
    </div>
  )
}
