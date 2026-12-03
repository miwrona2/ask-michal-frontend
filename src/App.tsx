import { useRef, useState } from 'react'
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
import { ChatError, streamChat, type ChatMessage } from './api/chat'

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

let nextId = 1

export default function App() {
  const [messages, setMessages] = useState<UiMessage[]>([])
  const [streaming, setStreaming] = useState(false)
  const abortRef = useRef<AbortController | null>(null)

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
                {messages.length === 0 && (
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
          </MessageList>

          <MessageInput
            placeholder="Zadaj pytanie…"
            attachButton={false}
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
