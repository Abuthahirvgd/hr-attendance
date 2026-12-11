// Meeting / event reminders for everyone signed in (admin and employees), on every page.
// A calendar entry with a time gets two reminders: 2 hours before and 30 minutes before.
// Each shows a popup that stays until dismissed and plays a short chime.
// Which reminders were shown is kept in localStorage, so a reload does not repeat them.
// Reminders only show while the app is open in a browser tab.
import { useEffect, useRef, useState } from 'react'
import { supabase, today, calType, calStart, fmtClock } from './supabase.js'

const STAGES = [
  { key: '30m', within: 30, label: 'in 30 minutes' },
  { key: '2h', within: 120, label: 'within 2 hours' },
]
const CHECK_MS = 20e3 // how often the clock is compared with the entries
const FETCH_MS = 2 * 60e3 // how often entries are reloaded (picks up newly added meetings)

const tomorrow = () => new Date(Date.now() + 864e5).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
// Date first (for clean-up), then id; the time is included so a changed time reminds again.
const seenKey = (c, stage) => `reminder:${c.date}:${c.id}:${c.time}:${stage}`

// The browser only allows sound after the user has clicked the page once, which logging in does.
let audio
function chime() {
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)()
    audio.resume()
    const t0 = audio.currentTime
    ;[[880, 0], [1175, 0.18], [880, 0.6], [1175, 0.78]].forEach(([hz, at]) => {
      const osc = audio.createOscillator()
      const gain = audio.createGain()
      osc.type = 'sine'
      osc.frequency.value = hz
      gain.gain.setValueAtTime(0.0001, t0 + at)
      gain.gain.exponentialRampToValueAtTime(0.25, t0 + at + 0.02)
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + at + 0.4)
      osc.connect(gain).connect(audio.destination)
      osc.start(t0 + at)
      osc.stop(t0 + at + 0.45)
    })
  } catch { /* no sound available: the popup still shows */ }
}

const until = (ms) => {
  const m = Math.max(1, Math.round(ms / 60e3))
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`
}

export default function Reminders() {
  const [shown, setShown] = useState([]) // [{ id, c, stage }]
  const [, tick] = useState(0)
  const entries = useRef([])

  // Load today's and tomorrow's timed entries (a 12:30 am meeting is reminded the evening before).
  useEffect(() => {
    // Forget reminders for past days.
    Object.keys(localStorage).filter((k) => k.startsWith('reminder:') && k.slice(9, 19) < today())
      .forEach((k) => localStorage.removeItem(k))
    let live = true
    const fetch = async () => {
      const { data } = await supabase.from('calendar_days').select('*')
        .gte('date', today()).lte('date', tomorrow()).not('time', 'is', null)
      if (live) entries.current = (data || []).filter((c) => calType(c.type).timed)
    }
    fetch()
    const id = setInterval(fetch, FETCH_MS)
    return () => { live = false; clearInterval(id) }
  }, [])

  // Compare the clock with each entry; show the stage it is in, once.
  useEffect(() => {
    const check = () => {
      const now = Date.now()
      const fresh = []
      entries.current.forEach((c) => {
        const left = (calStart(c) - now) / 60e3
        if (left <= 0) return
        const stage = STAGES.find((s) => left <= s.within)
        if (!stage || localStorage.getItem(seenKey(c, stage.key))) return
        localStorage.setItem(seenKey(c, stage.key), '1')
        fresh.push({ id: seenKey(c, stage.key), c, stage })
      })
      if (fresh.length) {
        // A newer reminder for the same entry replaces the older one.
        setShown((s) => [...s.filter((r) => !fresh.some((f) => f.c.id === r.c.id)), ...fresh])
        chime()
      }
      tick((n) => n + 1) // keeps the "starts in" countdown current
    }
    const first = setTimeout(check, 1500) // after the first fetch
    const id = setInterval(check, CHECK_MS)
    return () => { clearTimeout(first); clearInterval(id) }
  }, [])

  // While a reminder is open, the tab title says so (useful when the tab is in the background).
  useEffect(() => {
    if (!shown.length) return
    const was = document.title
    document.title = `🔔 ${shown[shown.length - 1].c.title || 'Reminder'} · ${document.title}`
    return () => { document.title = was }
  }, [shown])

  const close = (id) => setShown((s) => s.filter((r) => r.id !== id))
  const visible = shown.filter((r) => calStart(r.c) > Date.now())
  if (!visible.length) return null

  return (
    <div className="rm-stack" role="alert" aria-live="assertive">
      {visible.map(({ id, c, stage }) => {
        const type = calType(c.type).label
        return (
          <div key={id} className={'rm-card' + (stage.key === '30m' ? ' soon' : '')}>
            <div className="rm-icon" aria-hidden="true">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
              </svg>
            </div>
            <div className="rm-text">
              <small>{type} {stage.label}</small>
              <b>{c.title || type}</b>
              <span>
                {c.date === today() ? 'Today' : 'Tomorrow'} at {fmtClock(c.time)} · starts in {until(calStart(c) - Date.now())}
              </span>
            </div>
            <button className="ghost sm" onClick={() => close(id)}>Got it</button>
          </div>
        )
      })}
    </div>
  )
}
