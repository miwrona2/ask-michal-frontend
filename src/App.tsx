import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react'
import Markdown from 'react-markdown'
import { AccessError, ChatError, streamChat, type ChatMessage } from './api/chat'
import {
  ArrowDownIcon,
  BriefcaseIcon,
  CheckIcon,
  CodeIcon,
  CopyIcon,
  LockIcon,
  RotateIcon,
  SendIcon,
  SparklesIcon,
  StopIcon,
} from './icons'

interface UiMessage extends ChatMessage {
  id: number
  error?: boolean
}

const SUGGESTIONS: { label: string; prompt: string; icon: ReactNode }[] = [
  { label: 'Doświadczenie', prompt: 'Jakie ma doświadczenie zawodowe?', icon: <BriefcaseIcon /> },
  { label: 'Technologie', prompt: 'W jakich technologiach pracuje?', icon: <CodeIcon /> },
  { label: 'Projekty', prompt: 'Opowiedz o ciekawym projekcie', icon: <SparklesIcon /> },
]

// Pytanie zadane przed podaniem kodu – wysyłane ponownie po powrocie z /access.
const PENDING_KEY = 'askm_pending_question'

// Odległość od dołu (px), przy której lista dalej „przykleja się” do nowych tokenów.
const STICK_THRESHOLD = 80

type Access = 'ok' | 'needed' | 'invalid'

function initialAccess(): Access {
  const params = new URLSearchParams(window.location.search)
  if (params.get('access') !== 'invalid') return 'ok'
  window.history.replaceState(null, '', window.location.pathname)
  return 'invalid'
}

let nextId = 1

export default function App() {
  const [messages, setMessages] = useState<UiMessage[]>([])
  const [streaming, setStreaming] = useState(false)
  const [access, setAccess] = useState<Access>(initialAccess)
  const [input, setInput] = useState('')
  const [atBottom, setAtBottom] = useState(true)
  const abortRef = useRef<AbortController | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const stickRef = useRef(true)
  const inputRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    const pending = sessionStorage.getItem(PENDING_KEY)
    if (!pending || access !== 'ok') return
    sessionStorage.removeItem(PENDING_KEY)
    void send(pending)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Nowe tokeny przewijają listę tylko, jeśli użytkownik jest przy dole.
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (el && stickRef.current) el.scrollTop = el.scrollHeight
  }, [messages, access])

  // Textarea rośnie z treścią (limit w CSS przez max-height).
  useLayoutEffect(() => {
    const el = inputRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [input])

  function onScroll() {
    const el = scrollRef.current
    if (!el) return
    const near = el.scrollHeight - el.scrollTop - el.clientHeight < STICK_THRESHOLD
    stickRef.current = near
    setAtBottom(near)
  }

  function scrollToBottom() {
    const el = scrollRef.current
    stickRef.current = true
    el?.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
  }

  async function send(text: string) {
    const content = text.trim()
    if (!content || streaming) return

    const userMsg: UiMessage = { id: nextId++, role: 'user', content }
    const assistantId = nextId++
    // Historia wysyłana do backendu: bez komunikatów o błędach.
    const history: ChatMessage[] = [...messages, userMsg]
      .filter((m) => !m.error)
      .map(({ role, content }) => ({ role, content }))

    stickRef.current = true
    setMessages((prev) => [...prev, userMsg, { id: assistantId, role: 'assistant', content: '' }])
    setStreaming(true)

    const controller = new AbortController()
    abortRef.current = controller

    const update = (fn: (m: UiMessage) => UiMessage) =>
      setMessages((prev) => prev.map((m) => (m.id === assistantId ? fn(m) : m)))

    try {
      await streamChat(history, (delta) => update((m) => ({ ...m, content: m.content + delta })), controller.signal)
    } catch (err) {
      if (controller.signal.aborted) return
      if (err instanceof AccessError) {
        sessionStorage.setItem(PENDING_KEY, content)
        setAccess('needed')
        update((m) => ({ ...m, content: '' })) // pusta odpowiedź zniknie w finally
        return
      }
      const message =
        err instanceof ChatError ? err.message : 'Nie udało się połączyć z serwerem. Sprawdź połączenie i spróbuj ponownie.'
      update((m) => ({ ...m, content: message, error: true }))
    } finally {
      // Pusta odpowiedź (np. przerwana) nie zostaje w historii.
      setMessages((prev) => prev.filter((m) => m.id !== assistantId || m.content))
      setStreaming(false)
      abortRef.current = null
    }
  }

  function submit(e?: { preventDefault(): void }) {
    e?.preventDefault()
    if (!input.trim() || streaming || access !== 'ok') return
    void send(input)
    setInput('')
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    // Enter wysyła, Shift+Enter = nowa linia; nie przerywamy kompozycji IME.
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) submit(e)
  }

  function stop() {
    abortRef.current?.abort()
  }

  // Powrót do widoku powitalnego: przerywa ewentualny stream i czyści historię.
  function reset() {
    abortRef.current?.abort()
    stickRef.current = true
    setAtBottom(true)
    setMessages([])
    setInput('')
    inputRef.current?.focus()
  }

  const last = messages[messages.length - 1]
  const waitingForFirstToken = streaming && last?.role === 'assistant' && !last.content
  const empty = messages.length === 0

  return (
    <div className="thread">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark">M</span>
          <span className="brand-name">AskMichał</span>
        </div>
        {!empty && (
          <button type="button" className="topbar-action" onClick={reset} aria-label="Nowa rozmowa" title="Nowa rozmowa">
            <RotateIcon />
            <span>Nowa rozmowa</span>
          </button>
        )}
      </header>

      <div className="viewport" ref={scrollRef} onScroll={onScroll}>
        <div className="column">
          {empty && (
            <section className="welcome">
              <div className="welcome-hero">
                <h1>Poznaj Michała w&nbsp;rozmowie</h1>
                <p>
                  Jestem asystentem AI Michała. Zapytaj mnie o jego doświadczenie, projekty albo umiejętności –
                  odpowiadam na podstawie CV i opisów projektów.
                </p>
              </div>
              {access === 'ok' && (
                <div className="welcome-suggestions">
                  <p>Od czego zaczniemy?</p>
                  <div className="suggestions">
                    {SUGGESTIONS.map((s) => (
                      <button key={s.label} type="button" onClick={() => void send(s.prompt)}>
                        {s.icon}
                        <span>{s.label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </section>
          )}

          {messages
            .filter((m) => m.content)
            .map((m) =>
              m.role === 'user' ? (
                <div key={m.id} className="msg msg-user">
                  <div className="bubble">{m.content}</div>
                </div>
              ) : (
                <AssistantMessage key={m.id} message={m} streaming={streaming && m.id === last?.id} />
              ),
            )}

          {waitingForFirstToken && (
            <div className="msg msg-assistant">
              <div className="bubble typing" aria-label="Piszę odpowiedź…">
                <span />
                <span />
                <span />
              </div>
            </div>
          )}

          {access !== 'ok' && <AccessCard invalid={access === 'invalid'} />}
        </div>
      </div>

      <div className="composer-dock">
        {!atBottom && (
          <button type="button" className="scroll-bottom" onClick={scrollToBottom} aria-label="Przewiń na dół">
            <ArrowDownIcon />
          </button>
        )}
        <form className="composer" onSubmit={submit}>
          <textarea
            ref={inputRef}
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder={access === 'ok' ? 'Zapytaj o Michała…' : 'Najpierw podaj kod dostępu'}
            aria-label="Twoje pytanie"
            disabled={access !== 'ok'}
            autoFocus={access === 'ok'}
          />
          {streaming ? (
            <button type="button" className="composer-btn" onClick={stop} aria-label="Zatrzymaj odpowiedź" title="Zatrzymaj">
              <StopIcon />
            </button>
          ) : (
            <button
              type="submit"
              className="composer-btn"
              disabled={!input.trim() || access !== 'ok'}
              aria-label="Wyślij"
              title="Wyślij"
            >
              <SendIcon />
            </button>
          )}
        </form>
        <p className="disclaimer">Asystent AI może się mylić – ważne informacje potwierdź bezpośrednio u Michała.</p>
      </div>
    </div>
  )
}

function AssistantMessage({ message, streaming }: { message: UiMessage; streaming: boolean }) {
  const [copied, setCopied] = useState(false)

  function copy() {
    void navigator.clipboard?.writeText(message.content).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    })
  }

  if (message.error) {
    return (
      <div className="msg msg-assistant">
        <div className="bubble bubble-error" role="alert">
          {message.content}
        </div>
      </div>
    )
  }

  return (
    <div className="msg msg-assistant">
      <div className="bubble markdown">
        <Markdown>{message.content}</Markdown>
      </div>
      {!streaming && (
        <div className="actions">
          <button type="button" onClick={copy} aria-label="Kopiuj odpowiedź" title={copied ? 'Skopiowano' : 'Kopiuj'}>
            {copied ? <CheckIcon /> : <CopyIcon />}
          </button>
        </div>
      )}
    </div>
  )
}

function AccessCard({ invalid }: { invalid: boolean }) {
  const [code, setCode] = useState('')

  function submitCode(e: FormEvent) {
    e.preventDefault()
    const value = code.trim()
    if (!value) return
    // Backend ustawia ciasteczko HttpOnly i przekierowuje z powrotem na /.
    window.location.href = `/access?code=${encodeURIComponent(value)}`
  }

  return (
    <form className="access-card" onSubmit={submitCode}>
      <div className="access-icon">
        <LockIcon />
      </div>
      <h2>{invalid ? 'Nieprawidłowy kod' : 'Potrzebny kod dostępu'}</h2>
      <p>
        {invalid
          ? 'Ten kod dostępu jest nieprawidłowy. Sprawdź go i spróbuj ponownie.'
          : 'Czat jest dostępny dla osób z kodem dostępu. Jeśli masz link od Michała, otwórz go – albo wpisz kod poniżej.'}
      </p>
      <div className="access-row">
        <input
          type="text"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder="Kod dostępu"
          aria-label="Kod dostępu"
          autoComplete="off"
          autoFocus
        />
        <button type="submit" disabled={!code.trim()}>
          Wejdź
        </button>
      </div>
    </form>
  )
}
