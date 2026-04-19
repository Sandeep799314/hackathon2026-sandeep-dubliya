const BASE = ''

function getToken() { return localStorage.getItem('sw_token') }

async function request(path, options = {}) {
  const token = getToken()
  const headers = { 'Content-Type': 'application/json', ...options.headers }
  if (token) headers['Authorization'] = `Bearer ${token}`
  const res = await fetch(path, { ...options, headers })
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: 'Request failed' }))
    throw new Error(err.detail || 'Request failed')
  }
  return res.json()
}

export const api = {
  register:   (data) => request('/auth/register', { method: 'POST', body: JSON.stringify(data) }),
  login:      (data) => request('/auth/login',    { method: 'POST', body: JSON.stringify(data) }),
  me:         () => request('/auth/me'),
  getTickets: () => request('/tickets'),
  getTicket:  (id) => request(`/tickets/${id}`),
  getAuditLog:() => request('/audit-log'),

  runAgentStream: (ticketIds, onEvent) => {
    const token = getToken()
    return new Promise(async (resolve, reject) => {
      try {
        const res = await fetch('/agent/run', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
          body: JSON.stringify({ ticket_ids: ticketIds })
        })
        if (!res.ok) {
          const err = await res.json().catch(() => ({ detail: 'Agent run failed' }))
          throw new Error(err.detail || 'Agent run failed')
        }
        const reader = res.body.getReader()
        const decoder = new TextDecoder()
        let buffer = ''
        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          buffer += decoder.decode(value, { stream: true })
          const lines = buffer.split('\n')
          buffer = lines.pop()
          for (const line of lines) {
            if (line.startsWith('data: ')) {
              try { onEvent(JSON.parse(line.slice(6))) } catch {}
            }
          }
        }
        resolve()
      } catch(e) { reject(e) }
    })
  }
}
