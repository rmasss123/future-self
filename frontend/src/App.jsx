import { useState, useEffect, useRef } from 'react'

const API = import.meta.env.VITE_API_URL || 'http://localhost:8000'

const AGENT_STYLE = {
  "30": {
    emoji: "🌱",
    bg: "rgba(18, 38, 26, 0.55)",
    border: "rgba(45, 106, 74, 0.45)",
    accent: "#4ade80",
    glow: "0 0 60px rgba(74, 222, 128, 0.06)",
    msgBg: "rgba(18, 38, 26, 0.7)",
  },
  "45": {
    emoji: "🌳",
    bg: "rgba(38, 26, 6, 0.55)",
    border: "rgba(106, 76, 18, 0.45)",
    accent: "#fbbf24",
    glow: "0 0 60px rgba(251, 191, 36, 0.06)",
    msgBg: "rgba(38, 26, 6, 0.7)",
  },
  "80": {
    emoji: "🕯️",
    bg: "rgba(18, 8, 38, 0.55)",
    border: "rgba(80, 45, 120, 0.45)",
    accent: "#a78bfa",
    glow: "0 0 60px rgba(167, 139, 250, 0.06)",
    msgBg: "rgba(18, 8, 38, 0.7)",
  },
}

function buildAgents(currentAge) {
  const age = parseInt(currentAge) || 25
  return {
    "30": { ...AGENT_STYLE["30"], label: `You at ${age + 5}`,  sublabel: "5 years from now" },
    "45": { ...AGENT_STYLE["45"], label: `You at ${age + 20}`, sublabel: "20 years from now" },
    "80": { ...AGENT_STYLE["80"], label: "You at 80",           sublabel: "looking back" },
  }
}

// ─── Root ─────────────────────────────────────────────────────────────────────

export default function App() {
  const [screen, setScreen] = useState('landing')
  const [form, setForm] = useState({ name: '', age: '', dilemma: '' })
  const [sessionId, setSessionId] = useState(null)
  const [responses, setResponses] = useState({ "30": "", "45": "", "80": "" })
  const [done, setDone] = useState({ "30": false, "45": false, "80": false })
  const [activeSelf, setActiveSelf] = useState(null)
  const [chatMessages, setChatMessages] = useState([])
  const [chatInput, setChatInput] = useState('')
  const [chatLoading, setChatLoading] = useState(false)
  const [starting, setStarting] = useState(false)
  const [startError, setStartError] = useState(null)

  const esRef = useRef(null)
  const chatEndRef = useRef(null)
  const chatTextareaRef = useRef(null)

  // Auto-scroll chat
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [chatMessages])

  // Open SSE stream when we land on reveal
  useEffect(() => {
    if (!sessionId || screen !== 'reveal') return

    setResponses({ "30": "", "45": "", "80": "" })
    setDone({ "30": false, "45": false, "80": false })

    const es = new EventSource(`${API}/session/${sessionId}/stream`)
    esRef.current = es

    es.onmessage = (e) => {
      try {
        const data = JSON.parse(e.data)
        if (!data.done) {
          setResponses(prev => ({ ...prev, [data.agent]: prev[data.agent] + data.content }))
        } else {
          setDone(prev => {
            const next = { ...prev, [data.agent]: true }
            if (Object.values(next).every(Boolean)) es.close()
            return next
          })
        }
      } catch { /* malformed SSE frame, skip */ }
    }

    es.onerror = () => {
      es.close()
      setDone({ "30": true, "45": true, "80": true })
    }

    return () => es.close()
  }, [sessionId, screen])

  async function handleStart(e) {
    e.preventDefault()
    const { name, age, dilemma } = form
    if (!name.trim() || !age || !dilemma.trim()) return

    setStarting(true)
    setStartError(null)
    try {
      const res = await fetch(`${API}/session/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name.trim(), age: parseInt(age), dilemma: dilemma.trim() }),
      })
      if (!res.ok) {
        const err = await res.json().catch(() => ({ detail: 'Server error' }))
        throw new Error(err.detail || 'Failed to start session')
      }
      const data = await res.json()
      setSessionId(data.session_id)
      setScreen('reveal')
    } catch (err) {
      setStartError(err.message)
    } finally {
      setStarting(false)
    }
  }

  function enterChat(age) {
    setActiveSelf(age)
    setChatMessages([{ role: 'assistant', content: responses[age] }])
    setScreen('chat')
  }

  function backToReveal() {
    setScreen('reveal')
    setActiveSelf(null)
    setChatMessages([])
    setChatInput('')
  }

  async function sendMessage() {
    const msg = chatInput.trim()
    if (!msg || chatLoading) return

    setChatMessages(prev => [...prev, { role: 'user', content: msg }, { role: 'assistant', content: '' }])
    setChatInput('')
    setChatLoading(true)

    try {
      const res = await fetch(`${API}/session/${sessionId}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ future_self: activeSelf, message: msg }),
      })
      if (!res.ok) throw new Error('Chat request failed')

      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      while (true) {
        const { done: streamDone, value } = await reader.read()
        if (streamDone) break
        const text = decoder.decode(value, { stream: true })
        setChatMessages(prev => {
          const updated = [...prev]
          const last = updated[updated.length - 1]
          updated[updated.length - 1] = { ...last, content: last.content + text }
          return updated
        })
      }
    } catch (err) {
      console.error('Chat error:', err)
      setChatMessages(prev => {
        const updated = [...prev]
        updated[updated.length - 1] = { ...updated[updated.length - 1], content: '…' }
        return updated
      })
    } finally {
      setChatLoading(false)
      chatTextareaRef.current?.focus()
    }
  }

  function onChatKeyDown(e) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      sendMessage()
    }
  }

  const agents = buildAgents(form.age)

  if (screen === 'landing') {
    return (
      <Landing
        form={form}
        setForm={setForm}
        onSubmit={handleStart}
        starting={starting}
        error={startError}
      />
    )
  }

  if (screen === 'reveal') {
    return (
      <Reveal
        form={form}
        agents={agents}
        responses={responses}
        done={done}
        onEnterChat={enterChat}
      />
    )
  }

  return (
    <Chat
      activeSelf={activeSelf}
      agents={agents}
      messages={chatMessages}
      input={chatInput}
      setInput={setChatInput}
      onSend={sendMessage}
      onBack={backToReveal}
      loading={chatLoading}
      chatEndRef={chatEndRef}
      textareaRef={chatTextareaRef}
      onKeyDown={onChatKeyDown}
    />
  )
}

// ─── Landing Screen ────────────────────────────────────────────────────────────

function Landing({ form, setForm, onSubmit, starting, error }) {
  return (
    <div style={{
      minHeight: '100vh',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '32px 24px',
      background: 'radial-gradient(ellipse at 50% -10%, rgba(100, 50, 220, 0.14) 0%, #050508 55%)',
    }}>
      <div style={{ width: '100%', maxWidth: '560px' }}>
        {/* Eyebrow */}
        <div style={{
          fontSize: '11px',
          letterSpacing: '0.18em',
          color: 'rgba(255,255,255,0.28)',
          textTransform: 'uppercase',
          marginBottom: '22px',
          fontFamily: 'Georgia, serif',
        }}>
          Regret Minimizer
        </div>

        {/* Heading */}
        <h1 style={{
          fontSize: 'clamp(2.2rem, 7vw, 3.6rem)',
          fontWeight: '400',
          color: '#fff',
          lineHeight: 1.12,
          marginBottom: '14px',
          fontFamily: 'Georgia, serif',
          letterSpacing: '-0.025em',
        }}>
          What would you<br />tell yourself?
        </h1>

        <p style={{
          fontSize: '17px',
          color: 'rgba(255,255,255,0.45)',
          lineHeight: 1.65,
          marginBottom: '48px',
          fontFamily: 'Georgia, serif',
        }}>
          Three future versions of you respond to your biggest dilemma.
        </p>

        <form onSubmit={onSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {/* Name + Age row */}
          <div style={{ display: 'flex', gap: '14px', flexWrap: 'wrap' }}>
            <Field label="Your name" style={{ flex: '1 1 180px' }}>
              <Input
                type="text"
                placeholder="Alex"
                value={form.name}
                onChange={e => setForm(p => ({ ...p, name: e.target.value }))}
                required
              />
            </Field>
            <Field label="Age" style={{ flex: '0 0 100px' }}>
              <Input
                type="number"
                placeholder="25"
                min="13"
                max="79"
                value={form.age}
                onChange={e => setForm(p => ({ ...p, age: e.target.value }))}
                required
              />
            </Field>
          </div>

          {/* Dilemma */}
          <Field label="Your dilemma">
            <textarea
              placeholder="e.g. Should I quit my job and start something? Should I move cities? Is this relationship right for me?"
              value={form.dilemma}
              onChange={e => setForm(p => ({ ...p, dilemma: e.target.value }))}
              required
              rows={4}
              style={{
                width: '100%',
                background: 'rgba(255,255,255,0.04)',
                border: '1px solid rgba(255,255,255,0.1)',
                borderRadius: '10px',
                padding: '13px 16px',
                color: '#fff',
                fontSize: '15.5px',
                fontFamily: 'Georgia, serif',
                resize: 'vertical',
                lineHeight: 1.55,
              }}
            />
          </Field>

          {error && (
            <div style={{ color: '#f87171', fontSize: '14px', fontFamily: 'Georgia, serif' }}>
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={starting}
            style={{
              alignSelf: 'flex-start',
              background: starting ? 'rgba(255,255,255,0.08)' : '#fff',
              color: starting ? 'rgba(255,255,255,0.4)' : '#050508',
              border: 'none',
              borderRadius: '10px',
              padding: '13px 26px',
              fontSize: '15.5px',
              fontFamily: 'Georgia, serif',
              cursor: starting ? 'default' : 'pointer',
              letterSpacing: '-0.01em',
              transition: 'background 0.2s, color 0.2s',
            }}
          >
            {starting ? 'Reaching across time…' : 'Ask your future selves →'}
          </button>
        </form>
      </div>
    </div>
  )
}

function Field({ label, children, style }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '7px', ...style }}>
      <label style={{
        fontSize: '11px',
        letterSpacing: '0.1em',
        textTransform: 'uppercase',
        color: 'rgba(255,255,255,0.35)',
        fontFamily: 'Georgia, serif',
      }}>
        {label}
      </label>
      {children}
    </div>
  )
}

function Input(props) {
  return (
    <input
      {...props}
      style={{
        width: '100%',
        background: 'rgba(255,255,255,0.04)',
        border: '1px solid rgba(255,255,255,0.1)',
        borderRadius: '10px',
        padding: '12px 16px',
        color: '#fff',
        fontSize: '15.5px',
        fontFamily: 'Georgia, serif',
        ...props.style,
      }}
    />
  )
}

// ─── Reveal Screen ─────────────────────────────────────────────────────────────

function Reveal({ form, agents, responses, done, onEnterChat }) {
  const allDone = Object.values(done).every(Boolean)

  return (
    <div style={{
      minHeight: '100vh',
      padding: '52px 24px 60px',
      background: 'radial-gradient(ellipse at 50% -10%, rgba(80, 40, 180, 0.1) 0%, #050508 55%)',
    }}>
      {/* Header */}
      <div style={{ textAlign: 'center', marginBottom: '52px' }}>
        <h2 style={{
          fontSize: 'clamp(1.3rem, 3vw, 1.9rem)',
          fontWeight: '400',
          color: 'rgba(255,255,255,0.88)',
          fontFamily: 'Georgia, serif',
          marginBottom: '10px',
          letterSpacing: '-0.01em',
        }}>
          {allDone
            ? `${form.name}, here's what they said.`
            : `Reaching across time, ${form.name || 'you'}…`}
        </h2>
        <p style={{
          fontSize: '14px',
          color: 'rgba(255,255,255,0.3)',
          fontFamily: 'Georgia, serif',
          fontStyle: 'italic',
          maxWidth: '520px',
          margin: '0 auto',
          lineHeight: 1.5,
        }}>
          "{form.dilemma.length > 90 ? form.dilemma.slice(0, 90) + '…' : form.dilemma}"
        </p>
      </div>

      {/* Cards */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(270px, 1fr))',
        gap: '22px',
        maxWidth: '1080px',
        margin: '0 auto',
      }}>
        {["30", "45", "80"].map(slot => (
          <FutureSelfCard
            key={slot}
            agent={agents[slot]}
            text={responses[slot]}
            isDone={done[slot]}
            onTalk={() => onEnterChat(slot)}
          />
        ))}
      </div>
    </div>
  )
}

function FutureSelfCard({ agent: a, text, isDone, onTalk }) {

  return (
    <div style={{
      background: a.bg,
      border: `1px solid ${a.border}`,
      borderRadius: '18px',
      padding: '28px 26px',
      boxShadow: a.glow,
      display: 'flex',
      flexDirection: 'column',
      gap: '18px',
      minHeight: '340px',
      transition: 'border-color 0.4s',
    }}>
      {/* Card header */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
        <span style={{ fontSize: '26px', lineHeight: 1 }}>{a.emoji}</span>
        <div>
          <div style={{
            fontSize: '16px',
            color: a.accent,
            fontFamily: 'Georgia, serif',
            fontWeight: '500',
            letterSpacing: '-0.01em',
          }}>
            {a.label}
          </div>
          <div style={{
            fontSize: '11px',
            color: 'rgba(255,255,255,0.3)',
            fontFamily: 'Georgia, serif',
            letterSpacing: '0.06em',
            textTransform: 'uppercase',
            marginTop: '2px',
          }}>
            {a.sublabel}
          </div>
        </div>
      </div>

      <div style={{ height: '1px', background: a.border, opacity: 0.5 }} />

      {/* Body text */}
      <div style={{
        flex: 1,
        fontSize: '15px',
        lineHeight: 1.72,
        color: 'rgba(255,255,255,0.80)',
        fontFamily: 'Georgia, serif',
        whiteSpace: 'pre-wrap',
      }}>
        {text.length === 0 && !isDone ? (
          <span style={{
            color: 'rgba(255,255,255,0.25)',
            animation: 'pulse 1.8s ease-in-out infinite',
            display: 'inline-block',
          }}>
            ▍
          </span>
        ) : (
          <>
            {text}
            {!isDone && (
              <span style={{
                display: 'inline-block',
                width: '2px',
                height: '1em',
                background: a.accent,
                marginLeft: '2px',
                verticalAlign: 'text-bottom',
                animation: 'blink 0.9s step-end infinite',
              }} />
            )}
          </>
        )}
      </div>

      {/* Talk button */}
      {isDone && (
        <TalkButton accent={a.accent} border={a.border} onClick={onTalk} />
      )}
    </div>
  )
}

function TalkButton({ accent, border, onClick }) {
  const [hover, setHover] = useState(false)
  return (
    <button
      onClick={onClick}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        background: hover ? `${accent}18` : 'transparent',
        border: `1px solid ${hover ? accent : border}`,
        borderRadius: '10px',
        padding: '10px 18px',
        color: accent,
        fontSize: '14px',
        fontFamily: 'Georgia, serif',
        cursor: 'pointer',
        transition: 'background 0.2s, border-color 0.2s',
        letterSpacing: '0.01em',
      }}
    >
      Talk to this version →
    </button>
  )
}

// ─── Chat Screen ───────────────────────────────────────────────────────────────

function Chat({ activeSelf, agents, messages, input, setInput, onSend, onBack, loading, chatEndRef, textareaRef, onKeyDown }) {
  const a = agents[activeSelf]

  return (
    <div style={{
      minHeight: '100vh',
      display: 'flex',
      flexDirection: 'column',
      background: '#050508',
      maxWidth: '700px',
      margin: '0 auto',
    }}>
      {/* Header */}
      <div style={{
        padding: '18px 24px',
        borderBottom: '1px solid rgba(255,255,255,0.06)',
        display: 'flex',
        alignItems: 'center',
        gap: '18px',
        position: 'sticky',
        top: 0,
        background: 'rgba(5,5,8,0.96)',
        backdropFilter: 'blur(12px)',
        zIndex: 10,
      }}>
        <BackButton onClick={onBack} />
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flex: 1 }}>
          <span style={{ fontSize: '22px' }}>{a.emoji}</span>
          <div>
            <div style={{ fontSize: '15px', color: a.accent, fontFamily: 'Georgia, serif' }}>
              {a.label}
            </div>
            <div style={{ fontSize: '11px', color: 'rgba(255,255,255,0.28)', fontFamily: 'Georgia, serif', letterSpacing: '0.05em' }}>
              {a.sublabel}
            </div>
          </div>
        </div>
      </div>

      {/* Messages */}
      <div style={{
        flex: 1,
        padding: '32px 24px',
        display: 'flex',
        flexDirection: 'column',
        gap: '20px',
        overflowY: 'auto',
      }}>
        {messages.map((msg, i) => (
          <ChatBubble
            key={i}
            role={msg.role}
            content={msg.content}
            agent={a}
            isStreaming={msg.role === 'assistant' && i === messages.length - 1 && loading}
          />
        ))}
        <div ref={chatEndRef} />
      </div>

      {/* Input */}
      <div style={{
        padding: '14px 20px',
        borderTop: '1px solid rgba(255,255,255,0.06)',
        display: 'flex',
        gap: '10px',
        alignItems: 'flex-end',
        position: 'sticky',
        bottom: 0,
        background: 'rgba(5,5,8,0.96)',
        backdropFilter: 'blur(12px)',
      }}>
        <textarea
          ref={textareaRef}
          rows={1}
          value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={onKeyDown}
          disabled={loading}
          placeholder={`Ask ${a.label.toLowerCase()} anything…`}
          style={{
            flex: 1,
            background: 'rgba(255,255,255,0.05)',
            border: '1px solid rgba(255,255,255,0.1)',
            borderRadius: '12px',
            padding: '11px 16px',
            color: '#fff',
            fontSize: '15px',
            fontFamily: 'Georgia, serif',
            resize: 'none',
            maxHeight: '130px',
            lineHeight: 1.5,
            opacity: loading ? 0.5 : 1,
          }}
        />
        <SendButton accent={a.accent} onClick={onSend} disabled={loading} />
      </div>
    </div>
  )
}

function ChatBubble({ role, content, agent, isStreaming }) {
  const isUser = role === 'user'
  return (
    <div style={{
      maxWidth: '82%',
      alignSelf: isUser ? 'flex-end' : 'flex-start',
    }}>
      <div style={{
        background: isUser ? 'rgba(255,255,255,0.06)' : agent.msgBg,
        border: isUser ? '1px solid rgba(255,255,255,0.09)' : `1px solid ${agent.border}`,
        borderRadius: isUser ? '18px 18px 4px 18px' : '4px 18px 18px 18px',
        padding: '13px 18px',
        fontSize: '15px',
        lineHeight: 1.68,
        color: 'rgba(255,255,255,0.85)',
        fontFamily: 'Georgia, serif',
        whiteSpace: 'pre-wrap',
        wordBreak: 'break-word',
      }}>
        {content}
        {isStreaming && (
          <span style={{
            display: 'inline-block',
            width: '2px',
            height: '1em',
            background: agent.accent,
            marginLeft: '2px',
            verticalAlign: 'text-bottom',
            animation: 'blink 0.9s step-end infinite',
          }} />
        )}
        {!content && isStreaming && (
          <span style={{
            color: 'rgba(255,255,255,0.25)',
            animation: 'pulse 1.8s ease-in-out infinite',
            display: 'inline-block',
          }}>▍</span>
        )}
      </div>
    </div>
  )
}

function BackButton({ onClick }) {
  const [hover, setHover] = useState(false)
  return (
    <button
      onClick={onClick}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        background: 'none',
        border: 'none',
        color: hover ? 'rgba(255,255,255,0.7)' : 'rgba(255,255,255,0.35)',
        cursor: 'pointer',
        fontSize: '13px',
        fontFamily: 'Georgia, serif',
        padding: '4px 0',
        transition: 'color 0.2s',
        whiteSpace: 'nowrap',
      }}
    >
      ← All three
    </button>
  )
}

function SendButton({ accent, onClick, disabled }) {
  const [hover, setHover] = useState(false)
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        width: '44px',
        height: '44px',
        flexShrink: 0,
        background: disabled ? 'rgba(255,255,255,0.06)' : hover ? accent : `${accent}cc`,
        border: 'none',
        borderRadius: '12px',
        cursor: disabled ? 'default' : 'pointer',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        color: disabled ? 'rgba(255,255,255,0.3)' : '#050508',
        fontSize: '19px',
        transition: 'background 0.2s, color 0.2s',
      }}
    >
      ↑
    </button>
  )
}
