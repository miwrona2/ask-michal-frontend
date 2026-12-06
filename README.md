# AskMichał – frontend

React + Vite + TypeScript, własny UI czatu (zwykły CSS, wygląd wzorowany na demo mem0 / assistant-ui), markdown przez `react-markdown`.
W produkcji `npm run build` tworzy `dist/`, który serwuje FastAPI (`StaticFiles`) – bez Node w runtime.

## Skrypty
- `npm run dev` – dev server (5173), `/api` proxowane do FastAPI na `localhost:8000`
- `npm run dev:mock` – dev server z mockiem `/api/chat` (bez backendu; pytanie zawierające „błąd” zwraca 429)
- `npm run build` – build do `dist/`
- `npm run lint` – oxlint

## Kontrakt API
`POST /api/chat`, body `{ "messages": [{ "role": "user" | "assistant", "content": "..." }] }`,
odpowiedź `text/event-stream`:

```
data: {"type":"delta","text":"..."}
data: {"type":"done"}
data: {"type":"error","message":"..."}
```

Błędy przed rozpoczęciem streamu: zwykły status HTTP + JSON `{ "detail": "..." }` (429 = rate limit).
Szczegóły: `src/api/chat.ts`.
