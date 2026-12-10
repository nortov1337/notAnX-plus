import { MessageCircle, SendHorizontal } from 'lucide-react'
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import type { FormEvent, KeyboardEvent } from 'react'
import { Link, Navigate, useParams } from 'react-router'
import { api, messageOf, send } from '../api'
import { Avatar, displayDate, Empty, Failure, Loading, relativeDate } from '../components/common'
import { useResource } from '../resources'
import { useSession } from '../session'
import type { Conversation, ConversationSummary } from '../types'

const POLL_INTERVAL = 5000
const LIST_INTERVAL = 15000

function ConversationRow({ row, active }: { row: ConversationSummary; active: boolean }) {
  return (
    <Link className={'message-row' + (active ? ' active' : '')} to={'/messages/' + row.user.username}
      aria-current={active ? 'page' : undefined}>
      <Avatar user={row.user} size={38} />
      <span className="message-row-copy">
        <span className="message-row-head">
          <strong>{row.user.display_name}</strong>
          <time className="muted" dateTime={row.last_message_at}
            title={displayDate(row.last_message_at)}>{relativeDate(row.last_message_at)}</time>
        </span>
        <span className="message-preview muted">
          {row.last_from_me && 'You: '}{row.last_message}
        </span>
      </span>
      {row.unread > 0 && <span className="message-unread" aria-label={row.unread + ' unread'}>{row.unread}</span>}
    </Link>
  )
}

function ConversationPanel({ username, onChanged }: { username: string; onChanged: () => void }) {
  const path = '/messages/' + encodeURIComponent(username)
  const [conversation, setConversation] = useState<Conversation>()
  const [syncError, setSyncError] = useState('')
  const [syncRevision, setSyncRevision] = useState(0)
  const [loadingOlder, setLoadingOlder] = useState(false)
  const [olderError, setOlderError] = useState('')
  const [atBottom, setAtBottom] = useState(true)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const scroll = useRef<HTMLDivElement>(null)
  const anchor = useRef<{ element: Element; top: number } | null>(null)
  const latestFetched = useRef<number | undefined>(undefined)
  const lastAcknowledged = useRef(0)
  const firstId = conversation?.messages[0]?.id
  const lastId = conversation?.messages.at(-1)?.id ?? 0
  const notifyChanged = useEffectEvent(onChanged)

  useEffect(() => {
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout>

    async function poll() {
      const after = latestFetched.current
      let delay = POLL_INTERVAL
      try {
        const page = await api<Conversation>(after === undefined ? path : path + '?after=' + after,
          { signal: controller.signal })
        if (controller.signal.aborted) return
        latestFetched.current = page.messages.at(-1)?.id ?? after ?? 0
        setConversation((current) => current ? {
          ...current,
          user: page.user,
          can_send: page.can_send,
          messages: page.messages.length ? [...current.messages, ...page.messages] : current.messages,
        } : page)
        setSyncError('')
        if (after !== undefined && page.has_more) delay = 0
      } catch (failure) {
        if (controller.signal.aborted) return
        setSyncError(messageOf(failure))
      }
      timer = setTimeout(poll, delay)
    }

    void poll()
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [path, syncRevision])

  useLayoutEffect(() => {
    const box = scroll.current
    if (!box) return
    if (anchor.current) {
      const { element, top } = anchor.current
      box.scrollTop += element.getBoundingClientRect().top - top
      anchor.current = null
    } else if (atBottom) {
      box.scrollTop = box.scrollHeight
    }
  }, [firstId, lastId, atBottom])

  useEffect(() => {
    if (!atBottom || lastId <= lastAcknowledged.current) return
    const controller = new AbortController()
    let retry: ReturnType<typeof setTimeout>

    async function acknowledge() {
      try {
        await api(path + '/read', {
          method: 'POST', body: JSON.stringify({ through_id: lastId }), signal: controller.signal,
        })
        if (controller.signal.aborted) return
        lastAcknowledged.current = lastId
        notifyChanged()
      } catch {
        if (!controller.signal.aborted) retry = setTimeout(acknowledge, POLL_INTERVAL)
      }
    }

    void acknowledge()
    return () => {
      controller.abort()
      clearTimeout(retry)
    }
  }, [path, lastId, atBottom])

  function refresh() {
    setSyncRevision((revision) => revision + 1)
  }

  async function loadOlder() {
    if (firstId === undefined || loadingOlder) return
    setLoadingOlder(true)
    setOlderError('')
    try {
      const page = await api<Conversation>(path + '?before=' + firstId)
      const element = scroll.current?.querySelector('.message')
      if (element && page.messages.length) anchor.current = { element, top: element.getBoundingClientRect().top }
      setConversation((current) => current && ({
        ...current, messages: [...page.messages, ...current.messages], has_more: page.has_more,
      }))
    } catch (failure) {
      setOlderError(messageOf(failure))
    } finally {
      setLoadingOlder(false)
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy || !text.trim()) return
    setBusy(true)
    setError('')
    try {
      await send(path, 'POST', { text: text.trim() })
      setText('')
      setAtBottom(true)
      refresh()
      onChanged()
    } catch (failure) {
      setError(messageOf(failure))
    } finally {
      setBusy(false)
    }
  }

  function sendOnEnter(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      event.currentTarget.form?.requestSubmit()
    }
  }

  if (!conversation) {
    return <div className="messages-panel">{syncError ? <Failure error={syncError} retry={refresh} /> : <Loading />}</div>
  }

  return (
    <section className="messages-panel" aria-label={'Conversation with @' + conversation.user.username}>
      <header className="conversation-head">
        <Link className="text-button conversation-back" to="/messages">All messages</Link>
        <Avatar user={conversation.user} size={36} />
        <Link className="user-copy" to={'/u/' + conversation.user.username}>
          <strong>{conversation.user.display_name}</strong>
          <span className="muted">@{conversation.user.username}</span>
        </Link>
      </header>
      <div className="message-scroll" ref={scroll} onScroll={(event) => {
        const box = event.currentTarget
        setAtBottom(box.scrollHeight - box.scrollTop - box.clientHeight <= 2)
      }}>
        {conversation.has_more && (
          <button type="button" className="text-button older-messages" disabled={loadingOlder} onClick={loadOlder}>
            {loadingOlder ? 'Loading…' : 'Load older messages'}
          </button>
        )}
        <Failure error={olderError} retry={loadOlder} />
        {conversation.messages.length === 0 && (
          <p className="messages-note muted">This is the start of your conversation with @{conversation.user.username}.</p>
        )}
        {conversation.messages.map((message) => (
          <div className={'message' + (message.mine ? ' mine' : '')} key={message.id}>
            <div className="message-bubble">
              <p>{message.text}</p>
              <time dateTime={message.created_at} title={displayDate(message.created_at)}>
                {relativeDate(message.created_at)}
              </time>
            </div>
          </div>
        ))}
      </div>
      <Failure error={syncError} retry={refresh} />
      {conversation.can_send ? (
        <form className="message-composer" onSubmit={submit}>
          <textarea aria-label="Message text" placeholder={'Message @' + conversation.user.username}
            rows={1} maxLength={2000} value={text} disabled={busy}
            onChange={(event) => setText(event.target.value)} onKeyDown={sendOnEnter} />
          <button className="button primary" disabled={busy || !text.trim()}>
            <SendHorizontal size={17} /> {busy ? 'Sending…' : 'Send'}
          </button>
          <Failure error={error} />
        </form>
      ) : (
        <p className="messages-note muted">
          @{conversation.user.username} does not accept messages from you.
        </p>
      )}
    </section>
  )
}

function MessagesView({ username }: { username?: string }) {
  const conversations = useResource<ConversationSummary[]>('/messages')

  useEffect(() => {
    const timer = setInterval(() => conversations.refresh(), LIST_INTERVAL)
    return () => clearInterval(timer)
  }, [])

  return (
    <div className="messages-page">
      <header className="page-header header-inline">
        <h1>Messages</h1>
        <Link className="text-button" to="/">Back to feed</Link>
      </header>
      <div className={'messages-layout' + (username ? ' conversation-open' : '')}>
        <aside className="messages-list" aria-label="Conversations">
          <Failure error={conversations.error} retry={conversations.refresh} />
          {conversations.loading && !conversations.data && <Loading />}
          {conversations.data?.length === 0 && (
            <Empty icon={<MessageCircle size={26} />} title="No messages yet">
              Open a profile and choose Message to start a conversation.
            </Empty>
          )}
          {conversations.data?.map((row) => (
            <ConversationRow key={row.user.id} row={row} active={row.user.username === username} />
          ))}
        </aside>
        {username ? (
          <ConversationPanel key={username} username={username} onChanged={conversations.refresh} />
        ) : (
          <div className="messages-panel">
            <Empty icon={<MessageCircle size={26} />} title="Your messages">
              Choose a conversation or send a message from a profile.
            </Empty>
          </div>
        )}
      </div>
    </div>
  )
}

export function Messages() {
  const { account, loading } = useSession()
  const { username } = useParams()
  const from = '/messages' + (username ? '/' + username : '')
  if (loading) return <Loading />
  if (!account) return <Navigate to="/login" state={{ from }} replace />
  return <MessagesView username={username} />
}
