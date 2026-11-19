// Vercel serverless function: lets an admin create employees and reset passwords.
// Uses the secret service-role key, which must only live in Vercel environment variables.
import { createClient } from '@supabase/supabase-js'

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' })
  const sb = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false },
  })

  const token = (req.headers.authorization || '').replace('Bearer ', '')
  const { data: u } = await sb.auth.getUser(token)
  if (!u?.user) return res.status(401).json({ error: 'Please log in again' })
  const { data: me } = await sb.from('profiles').select('role,active').eq('id', u.user.id).single()
  if (me?.role !== 'admin' || !me.active) return res.status(403).json({ error: 'Admins only' })

  const b = req.body || {}
  if (b.action === 'create') {
    const empId = String(b.employee_id || '').trim().toUpperCase()
    if (!/^[A-Z0-9]{2,20}$/.test(empId)) return res.status(400).json({ error: 'Employee ID: 2-20 letters/numbers, no spaces' })
    if (!b.name?.trim()) return res.status(400).json({ error: 'Name is required' })
    if (!b.password || b.password.length < 6) return res.status(400).json({ error: 'Password needs at least 6 characters' })
    const { data, error } = await sb.auth.admin.createUser({
      email: `${empId.toLowerCase()}@hr.example.com`,
      password: b.password,
      email_confirm: true,
    })
    if (error) return res.status(400).json({ error: error.message.includes('already') ? 'That Employee ID already exists' : error.message })
    const { error: e2 } = await sb.from('profiles').insert({
      id: data.user.id, employee_id: empId, name: b.name.trim(),
      designation: b.designation || null, phone: b.phone || null, role: 'employee',
    })
    if (e2) { await sb.auth.admin.deleteUser(data.user.id); return res.status(400).json({ error: e2.message }) }
    return res.json({ ok: true })
  }

  if (b.action === 'reset') {
    if (!b.password || b.password.length < 6) return res.status(400).json({ error: 'Password needs at least 6 characters' })
    const { error } = await sb.auth.admin.updateUserById(b.id, { password: b.password })
    return error ? res.status(400).json({ error: error.message }) : res.json({ ok: true })
  }

  return res.status(400).json({ error: 'Unknown action' })
}
