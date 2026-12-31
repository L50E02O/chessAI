export const API_BASE = import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:8000'

async function _jsonResponse(response) {
  if (!response.ok) {
    const raw = await response.text()
    let message = raw
    try {
      const parsed = JSON.parse(raw)
      if (parsed && typeof parsed === 'object') {
        message = parsed.error || parsed.detail || parsed.message || raw
      }
    } catch {
      // Response body is plain text
    }
    throw new Error(message || 'API request failed')
  }
  return response.json()
}

export function bestMove(fen, signal, turn, depth) {
  return fetch(`${API_BASE}/api/best_move`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fen, turn, depth }),
    signal,
  }).then(_jsonResponse)
}

export function stopEngine(signal) {
  return fetch(`${API_BASE}/api/stop`, {
    method: 'POST',
    signal,
  })
    .then((res) => (res.ok ? res.json().catch(() => ({ stopped: true })) : { stopped: false }))
    .catch(() => ({ stopped: false }))
}

export function validateFen(fen, signal) {
  return fetch(`${API_BASE}/api/validate_fen`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fen }),
    signal,
  }).then(_jsonResponse)
}

export function clearContext(signal) {
  return fetch(`${API_BASE}/api/clear_context`, {
    method: 'POST',
    signal,
  }).then(_jsonResponse)
}

export function getContext(signal) {
  return fetch(`${API_BASE}/api/context`, {
    method: 'GET',
    signal,
  }).then(_jsonResponse)
}

export function getEngine(signal) {
  return fetch(`${API_BASE}/api/engine`, {
    method: 'GET',
    signal,
  }).then(_jsonResponse)
}
