import { useState } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import { api } from '../api/client'

export default function Login() {
  const [form, setForm] = useState({ email: '', password: '' })
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const navigate = useNavigate()

  const handle = (e) => setForm(f => ({ ...f, [e.target.name]: e.target.value }))

  const submit = async (e) => {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      const res = await api.login(form)
      localStorage.setItem('sw_token', res.access_token)
      localStorage.setItem('sw_user', res.username)
      navigate('/')
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div style={styles.page}>
      <div style={styles.card}>
        <div style={styles.logo}>SW</div>
        <h1 style={styles.title}>ShopWave<br/><span style={styles.sub}>Agent Console</span></h1>
        <form onSubmit={submit} style={styles.form}>
          <label style={styles.label}>Email</label>
          <input name="email" type="email" value={form.email} onChange={handle} required placeholder="you@example.com" />
          <label style={styles.label}>Password</label>
          <input name="password" type="password" value={form.password} onChange={handle} required placeholder="••••••••" />
          {error && <p style={styles.error}>{error}</p>}
          <button type="submit" style={styles.btn} disabled={loading}>
            {loading ? 'Logging in...' : 'Login →'}
          </button>
        </form>
        <p style={styles.foot}>No account? <Link to="/register">Register</Link></p>
      </div>
    </div>
  )
}

const styles = {
  page: {
    minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center',
    background: 'var(--bg3)',
  },
  card: {
    background: 'var(--bg2)', border: '1px solid var(--border)', borderRadius: 12,
    padding: '48px 40px', width: 380, animation: 'fadeIn 0.4s ease',
  },
  logo: {
    width: 48, height: 48, background: 'var(--accent)', color: '#0a0a0f',
    fontFamily: 'var(--font-display)', fontWeight: 800, fontSize: 18,
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    borderRadius: 10, marginBottom: 20,
  },
  title: {
    fontFamily: 'var(--font-display)', fontWeight: 800, fontSize: 26,
    lineHeight: 1.2, marginBottom: 32, color: 'var(--text)',
  },
  sub: { color: 'var(--text2)', fontWeight: 400, fontSize: 18 },
  form: { display: 'flex', flexDirection: 'column', gap: 12 },
  label: { color: 'var(--text2)', fontSize: 11, letterSpacing: '0.1em', textTransform: 'uppercase' },
  error: { color: 'var(--accent2)', fontSize: 12, marginTop: -4 },
  btn: {
    marginTop: 8, padding: '12px 0', background: 'var(--accent)', color: '#0a0a0f',
    fontFamily: 'var(--font-mono)', fontWeight: 700, fontSize: 14, borderRadius: 'var(--radius)',
    transition: 'opacity 0.2s',
  },
  foot: { marginTop: 20, textAlign: 'center', color: 'var(--text2)', fontSize: 13 },
}
