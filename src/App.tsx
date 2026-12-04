import { useEffect, useRef, useState, type FormEvent } from 'react'
import Markdown from 'react-markdown'
import '@chatscope/chat-ui-kit-styles/dist/default/styles.min.css'
import {
  ChatContainer,
  ConversationHeader,
  MainContainer,
  Message,
  MessageInput,
  MessageList,
  TypingIndicator,
} from '@chatscope/chat-ui-kit-react'
import { AccessError, ChatError, streamChat, type ChatMessage } from './api/chat'

interface UiMessage extends ChatMessage {
  id: number
  error?: boolean
}

const WELCOME =
  'Cześć! Jestem asystentem AI Michała. Zapytaj mnie o jego doświadczenie, projekty albo umiejętności.'

const SUGGESTIONS = [
  'Jakie ma doświadczenie zawodowe?',
  'W jakich technologiach pracuje?',
  'Opowiedz o ciekawym projekcie',
]

// Pytanie zadane przed podaniem kodu – wysyłane ponownie po powrocie z /access.
const PENDING_KEY = 'askm_pending_question'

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
  const [code, setCode] = useState('')
  const abortRef = useRef<AbortController | null>(null)

  useEffect(() => {
    const pending = sessionStorage.getItem(PENDING_KEY)
    if (!pending || access !== 'ok') return
    sessionStorage.removeItem(PENDING_KEY)
    void send(pending)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function send(text: string) {
    const content = text.trim()
    if (!content || streaming) return

    const userMsg: UiMessage = { id: nextId++, role: 'user', content }
    const assistantId = nextId++
    // Historia wysyłana do backendu: bez komunikatów o błędach.
    const history: ChatMessage[] = [...messages, userMsg]
      .filter((m) => !m.error)
      .map(({ role, content }) => ({ role, content }))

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

  function stop() {
    abortRef.current?.abort()
  }

  function submitCode(e: FormEvent) {
    e.preventDefault()
    const value = code.trim()
    if (!value) return
    // Backend ustawia ciasteczko HttpOnly i przekierowuje z powrotem na /.
    window.location.href = `/access?code=${encodeURIComponent(value)}`
  }

  const last = messages[messages.length - 1]
  const waitingForFirstToken = streaming && last?.role === 'assistant' && !last.content

  return (
    <div className="app">
      <MainContainer responsive>
        <ChatContainer>
          <ConversationHeader>
            <ConversationHeader.Content userName="AskMichał" info="Asystent AI · odpowiada na podstawie CV i projektów" />
          </ConversationHeader>

          <MessageList typingIndicator={waitingForFirstToken ? <TypingIndicator content="Piszę odpowiedź…" /> : undefined}>
            <Message model={{ type: 'custom', direction: 'incoming', position: 'single' }}>
              <Message.CustomContent>
                <p>{WELCOME}</p>
                {messages.length === 0 && access === 'ok' && (
                  <div className="suggestions">
                    {SUGGESTIONS.map((s) => (
                      <button key={s} type="button" onClick={() => void send(s)}>
                        {s}
                      </button>
                    ))}
                  </div>
                )}
              </Message.CustomContent>
            </Message>

            {messages
              .filter((m) => m.content)
              .map((m) => (
                <Message
                  key={m.id}
                  className={m.error ? 'message-error' : undefined}
                  model={{
                    type: 'custom',
                    direction: m.role === 'user' ? 'outgoing' : 'incoming',
                    position: 'single',
                  }}
                >
                  <Message.CustomContent>
                    {m.role === 'assistant' && !m.error ? (
                      <div className="markdown">
                        <Markdown>{m.content}</Markdown>
                      </div>
                    ) : (
                      <p>{m.content}</p>
                    )}
                  </Message.CustomContent>
                </Message>
              ))}
            {access !== 'ok' && (
              <Message model={{ type: 'custom', direction: 'incoming', position: 'single' }}>
                <Message.CustomContent>
                  <form className="access-form" onSubmit={submitCode}>
                    <p>
                      {access === 'invalid'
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
                </Message.CustomContent>
              </Message>
            )}
          </MessageList>

          <MessageInput
            placeholder="Zadaj pytanie…"
            attachButton={false}
            disabled={access !== 'ok'}
            sendDisabled={streaming}
            onSend={(_html, textContent) => void send(textContent)}
          />
        </ChatContainer>
      </MainContainer>

      {streaming && (
        <button type="button" className="stop" onClick={stop}>
          Zatrzymaj
        </button>
      )}
    </div>
  )
}
