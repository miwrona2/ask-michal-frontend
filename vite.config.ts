import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

// Mock backendu do pracy nad frontem bez FastAPI: `npm run dev:mock`.
// Streamuje odpowiedź w tym samym formacie SSE co prawdziwy /api/chat (patrz src/api/chat.ts).
function mockChatApi(): Plugin {
  const answer =
    'To jest **odpowiedź testowa** z mocka.\n\n' +
    'Prawdziwy backend (FastAPI) będzie streamował odpowiedź modelu w tym samym formacie:\n\n' +
    '- `data: {"type":"delta","text":"..."}`\n' +
    '- `data: {"type":"done"}`\n\n' +
    'Ostatnie pytanie: '

  return {
    name: 'mock-chat-api',
    configureServer(server) {
      server.middlewares.use('/api/chat', (req, res) => {
        let body = ''
        req.on('data', (chunk) => (body += chunk))
        req.on('end', async () => {
          const { messages } = JSON.parse(body || '{}') as { messages?: { content: string }[] }
          const question = messages?.at(-1)?.content ?? ''

          if (question.toLowerCase().includes('błąd')) {
            res.statusCode = 429
            res.setHeader('Content-Type', 'application/json')
            res.end(JSON.stringify({ detail: 'Za dużo pytań (mock 429).' }))
            return
          }

          res.setHeader('Content-Type', 'text/event-stream')
          res.setHeader('Cache-Control', 'no-cache')
          await new Promise((r) => setTimeout(r, 600))
          for (const word of (answer + `„${question}”`).split(/(?<= )/)) {
            if (res.closed) return
            res.write(`data: ${JSON.stringify({ type: 'delta', text: word })}\n\n`)
            await new Promise((r) => setTimeout(r, 40))
          }
          res.end(`data: ${JSON.stringify({ type: 'done' })}\n\n`)
        })
      })
    },
  }
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), mode === 'mock' && mockChatApi()],
  server: {
    // W dev front (5173) i API (8000) to osobne procesy; proxy daje ten sam origin co na produkcji.
    proxy: mode === 'mock' ? undefined : { '/api': 'http://localhost:8000', '/access': 'http://localhost:8000' },
  },
}))
