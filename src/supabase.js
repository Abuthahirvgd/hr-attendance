import { createClient } from '@supabase/supabase-js'

export const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_ANON_KEY
)

// Employee ID is turned into a hidden email, because Supabase logs in with email.
export const idToEmail = (id) => `${id.trim().toLowerCase()}@hr.example.com`

const TZ = 'Asia/Kolkata'
export const today = () => new Date().toLocaleDateString('en-CA', { timeZone: TZ })
export const fmtTime = (t) =>
  t ? new Date(t).toLocaleTimeString('en-IN', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }) : '-'

// 'YYYY-MM' -> ['YYYY-MM-01', ...]
export const daysOfMonth = (m) => {
  const [y, mo] = m.split('-').map(Number)
  const n = new Date(y, mo, 0).getDate()
  return Array.from({ length: n }, (_, i) => `${m}-${String(i + 1).padStart(2, '0')}`)
}

// Returns a label if the date is a day off, otherwise null.
// Sundays are off unless the calendar marks them as 'working'.
export function isOff(d, cal) {
  const c = cal[d]
  if (c?.type === 'holiday') return c.title || 'Holiday'
  if (c?.type === 'working') return null
  return new Date(d + 'T00:00:00').getDay() === 0 ? 'Sunday' : null
}

export function statusOf(d, att, leaves, cal) {
  if (att) return 'Present'
  if (leaves.some((l) => l.status === 'approved' && l.from_date <= d && d <= l.to_date)) return 'Leave'
  const off = isOff(d, cal)
  if (off) return off
  if (d > today()) return ''
  if (d === today()) return 'Not marked'
  return 'Absent'
}

export const tagClass = (s) =>
  'tag ' + (s === 'Present' ? 'ok' : s === 'Absent' ? 'bad' : s === 'Leave' || s === 'Not marked' ? 'warn' : '')
