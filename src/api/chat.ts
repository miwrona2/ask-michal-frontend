// Kontrakt z backendem (FastAPI):
//   POST /api/chat
//   body: { "messages": [{ "role": "user" | "assistant", "content": string }] }
//   odpowiedź: text/event-stream, każde zdarzenie to linia `data: <json>`:
//     { "type": "delta", "text": "..." }   – kolejny fragment odpowiedzi
//     { "type": "done" }                   – koniec odpowiedzi
//     { "type": "error", "message": "..." } – błąd po stronie serwera
//   Błędy przed streamem (np. 429 rate limit) jako zwykły JSON: { "detail": "..." }
//   401 = brak kodu dostępu; GET /access?code=<kod> ustawia ciasteczko i wraca na /
//   (zły kod → przekierowanie na /?access=invalid).

export type Role = 'user' | 'assistant'

export interface ChatMessage {
  role: Role
  content: string
}

type StreamEvent =
  | { type: 'delta'; text: string }
  | { type: 'done' }
  | { type: 'error'; message: string }

export class ChatError extends Error {}

/** 401 – brak ważnego kodu dostępu (ciasteczka z linku /access?code=…). */
export class AccessError extends ChatError {}

export async function streamChat(
  messages: ChatMessage[],
  onDelta: (text: string) => void,
  signal?: AbortSignal,
): Promise<void> {
  const res = await fetch('/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
    body: JSON.stringify({ messages }),
    signal,
  })

  if (res.status === 401) throw new AccessError('Brak dostępu.')
  if (!res.ok || !res.body) {
    throw new ChatError(await errorMessage(res))
  }

  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''

  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    buffer += value

    // Zdarzenia SSE są oddzielone pustą linią.
    let sep: number
    while ((sep = buffer.indexOf('\n\n')) !== -1) {
      const raw = buffer.slice(0, sep)
      buffer = buffer.slice(sep + 2)

      const data = raw
        .split('\n')
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).trimStart())
        .join('\n')
      if (!data) continue

      const event = JSON.parse(data) as StreamEvent
      if (event.type === 'delta') onDelta(event.text)
      else if (event.type === 'error') throw new ChatError(event.message)
      else if (event.type === 'done') return
    }
  }

  // Strumień zamknięty bez `done` – serwer padł albo połączenie zostało zerwane.
  throw new ChatError('Odpowiedź została przerwana. Spróbuj ponownie.')
}

async function errorMessage(res: Response): Promise<string> {
  try {
    // Serwer zwraca w `detail` konkretny powód (np. limit minutowy, dzienny lub globalny).
    const body = (await res.json()) as { detail?: unknown }
    if (typeof body.detail === 'string') return body.detail
  } catch {
    // odpowiedź nie była JSON-em
  }
  if (res.status === 429) return 'Za dużo pytań naraz. Spróbuj ponownie za chwilę.'
  return `Serwer zwrócił błąd (${res.status}). Spróbuj ponownie.`
}
