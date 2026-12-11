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

// A calendar entry as a "Coming up" list item, labelled by its type.
const CAL_TAG = { holiday: ['Holiday', 'warn'], 'half-day': ['Half day', 'warn'], event: ['Event', 'info'] }
export function calItem(c) {
  const [sub, tone] = CAL_TAG[c.type] || CAL_TAG.holiday
  return { key: 'c' + c.date, date: c.date, title: c.title || sub, sub, tone }
}

// Attendance rules (hours = check-out minus check-in, lunch hour included):
//   9h or more -> Present, 4h up to 9h -> Half day, under 4h -> Absent.
// On a calendar 'half-day', 4h or more counts as Present.
export const FULL_DAY_HOURS = 9
export const HALF_DAY_HOURS = 4

export const workedHours = (att) =>
  att?.check_in && att?.check_out ? (new Date(att.check_out) - new Date(att.check_in)) / 36e5 : null

// 8.5 -> '8h 30m'. Rounds down so it never shows more than was worked.
export const fmtHours = (h) => {
  if (h == null) return '-'
  const m = Math.max(0, Math.floor(h * 60))
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`
}

function statusFromHours(d, att, cal) {
  if (!att.check_out) return d === today() ? 'Working' : 'No check-out'
  const h = workedHours(att)
  const full = cal[d]?.type === 'half-day' ? HALF_DAY_HOURS : FULL_DAY_HOURS
  if (h >= full) return 'Present'
  if (h >= HALF_DAY_HOURS) return 'Half day'
  return 'Absent'
}

export function statusOf(d, att, leaves, cal) {
  if (att) return statusFromHours(d, att, cal)
  if (leaves.some((l) => l.status === 'approved' && l.from_date <= d && d <= l.to_date)) return 'Leave'
  const off = isOff(d, cal)
  if (off) return off
  if (d > today()) return ''
  if (d === today()) return 'Not marked'
  return 'Absent'
}

export const tagClass = (s) =>
  'tag ' + (s === 'Present' ? 'ok'
    : s === 'Absent' || s === 'No check-out' ? 'bad'
    : s === 'Leave' || s === 'Not marked' || s === 'Half day' ? 'warn' : '')

// For <input type="time">: timestamp -> 'HH:MM' in India time, and back.
export const toTimeInput = (t) =>
  t ? new Date(t).toLocaleTimeString('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) : ''
export const fromTimeInput = (date, hhmm) => (hhmm ? new Date(`${date}T${hhmm}:00+05:30`).toISOString() : null)
