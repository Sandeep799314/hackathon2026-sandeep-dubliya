import { useState, useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../api/client'

const TIER_COLOR = { vip: '#f0c040', premium: '#40c8a0', standard: '#8888aa' }
const TIER_BG    = { vip: '#f0c04015', premium: '#40c8a015', standard: '#8888aa15' }

export default function Dashboard() {
  const [tickets, setTickets]   = useState([])
  const [selected, setSelected] = useState(new Set())
  const [running, setRunning]   = useState(false)
  const [results, setResults]   = useState({})
  const [log, setLog]           = useState([])
  const [summary, setSummary]   = useState(null)
  const [tab, setTab]           = useState('tickets')
  const [detail, setDetail]     = useState(null)  // selected ticket for detail view
  const navigate = useNavigate()
  const username = localStorage.getItem('sw_user') || 'Agent'
  const logRef = useRef(null)

  useEffect(() => { api.getTickets().then(setTickets).catch(() => {}) }, [])
  useEffect(() => { if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight }, [log])

  const logout = () => { localStorage.removeItem('sw_token'); localStorage.removeItem('sw_user'); navigate('/login') }
  const toggleTicket = (id) => setSelected(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n })
  const selectAll = () => setSelected(new Set(tickets.map(t => t.ticket_id)))
  const clearAll  = () => setSelected(new Set())

  const runAgent = async () => {
    if (!selected.size) return
    setRunning(true); setLog([]); setSummary(null); setResults({}); setTab('live')
    try {
      await api.runAgentStream([...selected], (event) => {
        if (event.type === 'start')
          setLog(l => [...l, { t: 'info', m: `⚡ Processing ${event.total} tickets (${event.concurrency} concurrent)...` }])
        else if (event.type === 'ticket_done') {
          const r = event.result
          setResults(prev => ({ ...prev, [r.ticket_id]: r }))
          const toolList = r.tools_used && r.tools_used.length ? ` [${r.tools_used.join(' → ')}]` : ''
          setLog(l => [...l, { t: 'success', m: `✓ ${r.ticket_id} — ${r.tool_calls} tools, ${r.iterations} iters${toolList}` }])
        } else if (event.type === 'ticket_error') {
          setLog(l => [...l, { t: 'error', m: `✗ ${event.result.ticket_id} — ${event.result.error}` }])
        } else if (event.type === 'complete') {
          setSummary(event)
          setLog(l => [...l, { t: 'info', m: `━━ Complete: ${event.success}/${event.total} resolved ━━` }])
        }
      })
    } catch(e) { setLog(l => [...l, { t: 'error', m: `Fatal: ${e.message}` }]) }
    finally { setRunning(false) }
  }

  const resolvedTicket = detail ? results[detail.ticket_id] : null

  return (
    <div style={s.root}>
      {/* Sidebar */}
      <aside style={s.sidebar}>
        <div style={s.brand}>
          <div style={s.logo}>SW</div>
          <div>
            <div style={s.brandName}>ShopWave</div>
            <div style={s.brandSub}>Agent Console</div>
          </div>
        </div>
        <nav style={s.nav}>
          {[['tickets','⊞','Tickets'],['live','⟳','Live'],['results','✓','Results']].map(([id,icon,label]) => (
            <button key={id} onClick={() => { setTab(id); setDetail(null) }}
              style={{...s.navBtn, ...(tab===id && !detail ? s.navActive : {})}}>
              {icon} {label}
              {id==='live' && running && <span style={s.dot}/>}
              {id==='results' && Object.keys(results).length > 0 && <span style={s.badge}>{Object.keys(results).length}</span>}
            </button>
          ))}
        </nav>
        <div style={s.sideBottom}>
          <div style={s.userRow}>
            <div style={s.avatar}>{username[0].toUpperCase()}</div>
            <div><div style={{fontSize:13}}>{username}</div><div style={{fontSize:11,color:'var(--text2)'}}>Agent</div></div>
          </div>
          <button onClick={logout} style={s.logoutBtn}>Logout</button>
        </div>
      </aside>

      {/* Main */}
      <main style={s.main}>
        {/* Detail view */}
        {detail ? (
          <div style={s.detailPanel}>
            <div style={s.detailHeader}>
              <button onClick={() => setDetail(null)} style={s.backBtn}>← Back</button>
              <div>
                <span style={{...s.tierBadge, color: TIER_COLOR[detail.tier_name] || '#888', background: TIER_BG[detail.tier_name] || '#88888815'}}>
                  {(detail.tier_name || 'unknown').toUpperCase()}
                </span>
                <span style={s.detailId}>{detail.ticket_id}</span>
              </div>
              {resolvedTicket && <span style={{...s.statusPill, background:'#40c8a022', color:'var(--accent3)'}}>✓ Resolved</span>}
            </div>
            <div style={s.detailBody}>
              <div style={s.detailLeft}>
                <div style={s.detailCard}>
                  <div style={s.detailCardTitle}>Ticket Info</div>
                  <div style={s.field}><span style={s.fieldLabel}>Subject</span><span style={s.fieldVal}>{detail.subject}</span></div>
                  <div style={s.field}><span style={s.fieldLabel}>Customer</span><span style={s.fieldVal}>{detail.customer_email}</span></div>
                  <div style={s.field}><span style={s.fieldLabel}>Source</span><span style={s.fieldVal}>{detail.source}</span></div>
                  <div style={s.field}><span style={s.fieldLabel}>Created</span><span style={s.fieldVal}>{new Date(detail.created_at).toLocaleString()}</span></div>
                  <div style={{marginTop:12}}>
                    <div style={s.fieldLabel}>Message</div>
                    <div style={s.msgBox}>{detail.body}</div>
                  </div>
                </div>
                {detail.expected_action && (
                  <div style={s.detailCard}>
                    <div style={s.detailCardTitle}>Expected Action</div>
                    <div style={{color:'var(--text2)', fontSize:12, lineHeight:1.6}}>{detail.expected_action}</div>
                  </div>
                )}
              </div>
              <div style={s.detailRight}>
                {resolvedTicket ? (
                  <div style={s.detailCard}>
                    <div style={s.detailCardTitle}>Agent Resolution</div>
                    <div style={{display:'flex',gap:16,marginBottom:12,flexWrap:'wrap'}}>
                      <div style={s.statChip}>🔧 {resolvedTicket.tool_calls} tool calls</div>
                      <div style={s.statChip}>🔄 {resolvedTicket.iterations} iterations</div>
                      {resolvedTicket.was_escalated
                        ? <div style={{...s.statChip, color:'#f0c040'}}>↑ Escalated</div>
                        : <div style={{...s.statChip, color:'var(--accent3)'}}>✓ Resolved</div>
                      }
                    </div>
                    {resolvedTicket.tools_used && resolvedTicket.tools_used.length > 0 && (
                      <div style={{display:'flex',gap:6,flexWrap:'wrap',marginBottom:16}}>
                        {resolvedTicket.tools_used.map((t,i) => (
                          <span key={i} style={{fontSize:10,padding:'2px 8px',borderRadius:20,background:'var(--bg3)',color:'var(--text2)',fontFamily:'var(--font-mono)'}}>{t}</span>
                        ))}
                      </div>
                    )}
                    {resolvedTicket.customer_reply ? (
                      <div>
                        <div style={s.fieldLabel}>Reply sent to customer</div>
                        <div style={{...s.replyBox, marginTop:8}}>{resolvedTicket.customer_reply}</div>
                      </div>
                    ) : (
                      <div style={{color:'var(--text2)',fontSize:12,marginTop:8}}>No reply captured</div>
                    )}
                    {resolvedTicket.escalation_summary && (
                      <div style={{marginTop:12}}>
                        <div style={s.fieldLabel}>Escalation Summary</div>
                        <div style={{...s.msgBox,marginTop:6,fontSize:12,color:'var(--text2)'}}>{resolvedTicket.escalation_summary}</div>
                      </div>
                    )}
                  </div>
                ) : (
                  <div style={s.detailCard}>
                    <div style={s.detailCardTitle}>Not Yet Processed</div>
                    <p style={{color:'var(--text2)', fontSize:12}}>Select this ticket and run the agent to see resolution.</p>
                    <button onClick={() => { setSelected(new Set([detail.ticket_id])); setDetail(null); }} style={s.runOneBtn}>
                      ▶ Run This Ticket
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : tab === 'tickets' ? (
          <>
            <div style={s.header}>
              <div>
                <h2 style={s.pageTitle}>Support Tickets</h2>
                <p style={s.pageDesc}>{tickets.length} tickets — click to view details, select to run agent</p>
              </div>
              <div style={s.actions}>
                <button onClick={selectAll} style={s.ghostBtn}>Select All</button>
                <button onClick={clearAll} style={s.ghostBtn}>Clear</button>
                <button onClick={runAgent} disabled={!selected.size || running}
                  style={{...s.runBtn, opacity: !selected.size || running ? 0.5 : 1}}>
                  {running ? '⟳ Running...' : `▶ Run (${selected.size})`}
                </button>
              </div>
            </div>
            <div style={s.ticketGrid}>
              {tickets.map(t => {
                const tierName = t.tier === 1 ? 'standard' : t.tier === 2 ? 'premium' : 'vip'
                const enriched = {...t, tier_name: tierName}
                const sel = selected.has(t.ticket_id)
                const res = results[t.ticket_id]
                return (
                  <div key={t.ticket_id} style={{...s.ticketCard, ...(sel ? s.ticketSel : {}), ...(res ? s.ticketDone : {})}}>
                    <div style={s.ticketTop}>
                      <div style={{display:'flex',alignItems:'center',gap:8}}>
                        <input type="checkbox" checked={sel} onChange={() => toggleTicket(t.ticket_id)}
                          style={{accentColor:'var(--accent)', cursor:'pointer'}} onClick={e => e.stopPropagation()} />
                        <span style={{...s.tierBadge, color: TIER_COLOR[tierName], background: TIER_BG[tierName]}}>
                          {tierName.toUpperCase()}
                        </span>
                      </div>
                      <span style={s.ticketId}>{t.ticket_id}</span>
                      {res && <span style={{color:'var(--accent3)', fontWeight:700}}>✓</span>}
                    </div>
                    <div style={s.ticketSubject} onClick={() => setDetail(enriched)}>{t.subject}</div>
                    <div style={s.ticketEmail}>{t.customer_email}</div>
                    <div style={s.ticketPreview}>{t.body.slice(0, 90)}...</div>
                    <button onClick={() => setDetail(enriched)} style={s.viewBtn}>View Details →</button>
                  </div>
                )
              })}
            </div>
          </>
        ) : tab === 'live' ? (
          <div style={s.livePage}>
            <div style={s.header}>
              <div>
                <h2 style={s.pageTitle}>Live Processing</h2>
                <p style={s.pageDesc}>{running ? `Processing ${selected.size} tickets...` : 'Agent console'}</p>
              </div>
              {!running && selected.size > 0 && (
                <button onClick={runAgent} style={s.runBtn}>▶ Run ({selected.size})</button>
              )}
            </div>
            <div style={s.liveWrap}>
              <div style={s.consoleHeader}>
                <span style={{color:'var(--text2)',fontSize:11,letterSpacing:'0.08em'}}>CONSOLE</span>
                {running && <span style={{color:'var(--accent2)',fontSize:11,animation:'pulse 1.2s infinite'}}>● LIVE</span>}
              </div>
              <div ref={logRef} style={s.console}>
                {!log.length && <span style={{color:'var(--text2)'}}>// Select tickets and click Run</span>}
                {log.map((e,i) => (
                  <div key={i} style={{display:'flex',gap:12,fontSize:12,lineHeight:1.7,
                    color: e.t==='success'?'var(--accent3)': e.t==='error'?'var(--accent2)':'var(--text2)'}}>
                    <span style={{color:'#444460',flexShrink:0,fontSize:11}}>{new Date().toLocaleTimeString()}</span>
                    {e.m}
                  </div>
                ))}
              </div>
              {summary && (
                <div style={s.summaryRow}>
                  {[['Total',summary.total,'var(--text)'],['Resolved',summary.success,'var(--accent3)'],['Failed',summary.failed,'var(--accent2)']].map(([l,v,c]) => (
                    <div key={l} style={s.summaryCard}>
                      <span style={{fontFamily:'var(--font-display)',fontSize:32,fontWeight:800,color:c}}>{v}</span>
                      <span style={{fontSize:11,color:'var(--text2)',textTransform:'uppercase',letterSpacing:'0.08em'}}>{l}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div style={s.resultsPage}>
            <div style={s.header}>
              <div>
                <h2 style={s.pageTitle}>Results</h2>
                <p style={s.pageDesc}>{Object.keys(results).length} tickets processed</p>
              </div>
            </div>
            <div style={s.resultsList}>
              {!Object.keys(results).length && <div style={s.empty}>No results yet. Run the agent first.</div>}
              {Object.values(results).map(r => {
                const ticket = tickets.find(t => t.ticket_id === r.ticket_id)
                return (
                  <div key={r.ticket_id} style={s.resultCard}>
                    {/* Header */}
                    <div style={s.resultHead}>
                      <span style={{fontFamily:'var(--font-display)',fontWeight:700,fontSize:15}}>{r.ticket_id}</span>
                      {ticket && <span style={{color:'var(--text2)',fontSize:12}}>{ticket.subject}</span>}
                      <div style={{marginLeft:'auto',display:'flex',gap:12,fontSize:12,color:'var(--text2)',alignItems:'center'}}>
                        <span>🔧 {r.tool_calls} tools</span>
                        <span>🔄 {r.iterations} iters</span>
                        {r.was_escalated
                          ? <span style={{...s.statusPill, background:'#f0c04022',color:'#f0c040'}}>↑ ESCALATED</span>
                          : <span style={{...s.statusPill, background:'#40c8a022',color:'var(--accent3)'}}>✓ RESOLVED</span>
                        }
                      </div>
                    </div>
                    {/* Tool chain badges */}
                    {r.tools_used && r.tools_used.length > 0 && (
                      <div style={{padding:'8px 20px', borderBottom:'1px solid var(--border)', display:'flex', gap:6, flexWrap:'wrap', alignItems:'center'}}>
                        <span style={{fontSize:10,color:'var(--text2)',marginRight:4}}>TOOLS:</span>
                        {r.tools_used.map((tool, i) => (
                          <span key={i} style={{fontSize:10, padding:'2px 8px', borderRadius:20,
                            background: tool==='send_reply'?'#40c8a022': tool==='escalate'?'#f0c04022': tool==='issue_refund'?'#ff444422':'var(--bg3)',
                            color: tool==='send_reply'?'var(--accent3)': tool==='escalate'?'#f0c040': tool==='issue_refund'?'#ff6666':'var(--text2)',
                            fontFamily:'var(--font-mono)'}}>{tool}</span>
                        ))}
                      </div>
                    )}
                    {/* Customer Reply — main thing to show */}
                    {r.customer_reply ? (
                      <div style={{padding:'16px 20px', borderBottom: r.escalation_summary ? '1px solid var(--border)' : 'none'}}>
                        <div style={{fontSize:10,color:'var(--text2)',textTransform:'uppercase',letterSpacing:'0.08em',marginBottom:8}}>
                          Reply sent to customer
                        </div>
                        <div style={s.replyBox}>{r.customer_reply}</div>
                      </div>
                    ) : (
                      <div style={{padding:'16px 20px', color:'var(--text2)', fontSize:12, fontStyle:'italic'}}>
                        No reply sent yet
                      </div>
                    )}
                    {/* Escalation summary if escalated */}
                    {r.escalation_summary && (
                      <div style={{padding:'12px 20px', background:'#f0c04008', borderTop:'1px solid var(--border)'}}>
                        <div style={{fontSize:10,color:'#f0c040',textTransform:'uppercase',letterSpacing:'0.08em',marginBottom:6}}>
                          Escalation summary
                        </div>
                        <div style={{fontSize:12,color:'var(--text2)',lineHeight:1.6}}>{r.escalation_summary}</div>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        )}
      </main>
    </div>
  )
}

const s = {
  root: { display:'flex', height:'100vh', overflow:'hidden' },
  sidebar: { width:220, background:'var(--bg2)', borderRight:'1px solid var(--border)', display:'flex', flexDirection:'column', flexShrink:0 },
  brand: { display:'flex', alignItems:'center', gap:12, padding:'24px 20px 20px', borderBottom:'1px solid var(--border)' },
  logo: { width:36, height:36, background:'var(--accent)', color:'#0a0a0f', fontFamily:'var(--font-display)', fontWeight:800, fontSize:14, display:'flex', alignItems:'center', justifyContent:'center', borderRadius:8 },
  brandName: { fontFamily:'var(--font-display)', fontWeight:700, fontSize:15 },
  brandSub: { fontSize:10, color:'var(--text2)', textTransform:'uppercase', letterSpacing:'0.08em' },
  nav: { padding:'16px 12px', display:'flex', flexDirection:'column', gap:4, flex:1 },
  navBtn: { display:'flex', alignItems:'center', gap:8, padding:'9px 12px', background:'transparent', color:'var(--text2)', borderRadius:'var(--radius)', fontSize:13, textAlign:'left', transition:'all 0.15s', position:'relative' },
  navActive: { background:'var(--bg3)', color:'var(--text)' },
  dot: { width:6, height:6, background:'var(--accent2)', borderRadius:'50%', display:'inline-block', animation:'pulse 1.2s infinite', marginLeft:'auto' },
  badge: { marginLeft:'auto', background:'var(--accent3)', color:'#0a0a0f', borderRadius:20, fontSize:10, padding:'1px 6px', fontWeight:700 },
  sideBottom: { padding:'16px 20px', borderTop:'1px solid var(--border)' },
  userRow: { display:'flex', alignItems:'center', gap:10, marginBottom:12 },
  avatar: { width:32, height:32, background:'var(--bg3)', border:'1px solid var(--border)', borderRadius:'50%', display:'flex', alignItems:'center', justifyContent:'center', fontWeight:700, fontSize:13 },
  logoutBtn: { width:'100%', padding:'7px 0', background:'transparent', color:'var(--text2)', border:'1px solid var(--border)', borderRadius:'var(--radius)', fontSize:12, cursor:'pointer' },
  main: { flex:1, overflow:'auto', display:'flex', flexDirection:'column' },
  header: { display:'flex', alignItems:'center', justifyContent:'space-between', padding:'28px 32px 20px', borderBottom:'1px solid var(--border)', flexShrink:0 },
  pageTitle: { fontFamily:'var(--font-display)', fontWeight:700, fontSize:22, marginBottom:4 },
  pageDesc: { color:'var(--text2)', fontSize:12 },
  actions: { display:'flex', gap:10, alignItems:'center' },
  ghostBtn: { padding:'8px 16px', background:'transparent', color:'var(--text2)', border:'1px solid var(--border)', borderRadius:'var(--radius)', fontSize:12, cursor:'pointer' },
  runBtn: { padding:'10px 22px', background:'var(--accent)', color:'#0a0a0f', borderRadius:'var(--radius)', fontFamily:'var(--font-mono)', fontWeight:700, fontSize:13, cursor:'pointer', transition:'opacity 0.2s' },
  ticketGrid: { display:'grid', gridTemplateColumns:'repeat(auto-fill, minmax(300px, 1fr))', gap:16, padding:32, alignContent:'start' },
  ticketCard: { background:'var(--bg2)', border:'1px solid var(--border)', borderRadius:10, padding:18, transition:'all 0.15s' },
  ticketSel: { border:'1px solid var(--accent)', background:'#f0c04008' },
  ticketDone: { opacity:0.75 },
  ticketTop: { display:'flex', alignItems:'center', gap:8, marginBottom:10 },
  tierBadge: { fontSize:10, fontWeight:700, letterSpacing:'0.06em', padding:'2px 8px', borderRadius:20 },
  ticketId: { fontSize:11, color:'var(--text2)', marginLeft:'auto' },
  ticketSubject: { fontFamily:'var(--font-display)', fontWeight:600, fontSize:13, marginBottom:4, cursor:'pointer', color:'var(--text)' },
  ticketEmail: { color:'var(--text2)', fontSize:11, marginBottom:6 },
  ticketPreview: { color:'var(--text2)', fontSize:12, lineHeight:1.5, marginBottom:10 },
  viewBtn: { background:'transparent', color:'var(--accent)', border:'none', fontSize:12, cursor:'pointer', padding:0 },
  livePage: { display:'flex', flexDirection:'column', flex:1 },
  liveWrap: { flex:1, display:'flex', flexDirection:'column', padding:32, gap:16 },
  consoleHeader: { display:'flex', alignItems:'center', justifyContent:'space-between', padding:'10px 16px', background:'var(--bg3)', borderRadius:'var(--radius)', border:'1px solid var(--border)' },
  console: { flex:1, background:'var(--bg)', border:'1px solid var(--border)', borderRadius:8, padding:20, overflow:'auto', minHeight:300, display:'flex', flexDirection:'column', gap:4 },
  summaryRow: { display:'flex', gap:24, padding:'20px 24px', background:'var(--bg2)', border:'1px solid var(--border)', borderRadius:10 },
  summaryCard: { display:'flex', flexDirection:'column', gap:4 },
  resultsPage: { display:'flex', flexDirection:'column', flex:1 },
  resultsList: { flex:1, overflow:'auto', padding:32, display:'flex', flexDirection:'column', gap:16 },
  empty: { color:'var(--text2)', padding:40, textAlign:'center' },
  resultCard: { background:'var(--bg2)', border:'1px solid var(--border)', borderRadius:10, overflow:'hidden' },
  resultHead: { display:'flex', alignItems:'center', gap:12, padding:'14px 20px', borderBottom:'1px solid var(--border)', flexWrap:'wrap' },
  resultPre: { fontFamily:'var(--font-mono)', fontSize:12, color:'var(--text2)', whiteSpace:'pre-wrap', wordBreak:'break-word', lineHeight:1.7, padding:'16px 20px', margin:0 },
  replyBox: { background:'var(--bg3)', border:'1px solid var(--border)', borderRadius:8, padding:'14px 16px', fontSize:13, lineHeight:1.8, color:'var(--text)', whiteSpace:'pre-wrap', wordBreak:'break-word' },
  statChip: { fontSize:12, padding:'4px 12px', background:'var(--bg3)', border:'1px solid var(--border)', borderRadius:20, color:'var(--text2)' },
  statusPill: { fontSize:10, padding:'2px 10px', borderRadius:20, fontWeight:700, letterSpacing:'0.06em' },
  // Detail styles
  detailPanel: { flex:1, display:'flex', flexDirection:'column', overflow:'auto' },
  detailHeader: { display:'flex', alignItems:'center', gap:16, padding:'20px 32px', borderBottom:'1px solid var(--border)', flexShrink:0 },
  backBtn: { background:'transparent', color:'var(--text2)', border:'1px solid var(--border)', borderRadius:'var(--radius)', padding:'7px 14px', fontSize:12, cursor:'pointer' },
  detailId: { fontFamily:'var(--font-display)', fontWeight:700, fontSize:16, marginLeft:8 },
  detailBody: { display:'flex', gap:24, padding:32, flex:1, overflow:'auto' },
  detailLeft: { flex:1, display:'flex', flexDirection:'column', gap:16 },
  detailRight: { flex:1, display:'flex', flexDirection:'column', gap:16 },
  detailCard: { background:'var(--bg2)', border:'1px solid var(--border)', borderRadius:10, padding:20 },
  detailCardTitle: { fontFamily:'var(--font-display)', fontWeight:700, fontSize:14, marginBottom:16, color:'var(--text)', borderBottom:'1px solid var(--border)', paddingBottom:10 },
  field: { display:'flex', gap:12, marginBottom:8, alignItems:'flex-start' },
  fieldLabel: { color:'var(--text2)', fontSize:11, textTransform:'uppercase', letterSpacing:'0.06em', width:80, flexShrink:0, paddingTop:1 },
  fieldVal: { color:'var(--text)', fontSize:13 },
  msgBox: { background:'var(--bg3)', border:'1px solid var(--border)', borderRadius:6, padding:14, fontSize:13, lineHeight:1.7, color:'var(--text)', marginTop:6 },
  responseBox: { background:'var(--bg)', border:'1px solid var(--border)', borderRadius:6, padding:14, fontSize:12, lineHeight:1.7, color:'var(--text2)', whiteSpace:'pre-wrap', wordBreak:'break-word', marginTop:6, fontFamily:'var(--font-mono)', maxHeight:400, overflow:'auto' },
  runOneBtn: { marginTop:16, padding:'10px 20px', background:'var(--accent)', color:'#0a0a0f', borderRadius:'var(--radius)', fontWeight:700, fontSize:13, cursor:'pointer', border:'none', fontFamily:'var(--font-mono)' },
}
