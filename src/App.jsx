import { useEffect, useState } from 'react'
import { supabase, idToEmail } from './supabase.js'
import Employee, { EMPLOYEE_TABS } from './Employee.jsx'
import Admin, { ADMIN_TABS } from './Admin.jsx'
import { Tabs, Avatar, usePhotoUrl } from './Shared.jsx'
import Reminders from './Reminders.jsx'

function Login({ msg }) {
  const [id, setId] = useState('')
  const [pw, setPw] = useState('')
  const [err, setErr] = useState(msg || '')
  const [busy, setBusy] = useState(false)

  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    setErr('')
    const { error } = await supabase.auth.signInWithPassword({ email: idToEmail(id), password: pw })
    if (error) setErr('Wrong Employee ID or password')
    setBusy(false)
  }

  return (
    <div className="login-wrap">
    <form className="card login" onSubmit={submit}>
      <img className="login-logo" src="/cflogocircle.png" alt="Carter Finch" />
      <h2>Welcome back</h2>
      <p className="muted" style={{ marginBottom: 20 }}>Sign in to HR Attendance with your Employee ID.</p>
      <label>Employee ID</label>
      <input value={id} onChange={(e) => setId(e.target.value)} autoCapitalize="characters" required />
      <label>Password</label>
      <input type="password" value={pw} onChange={(e) => setPw(e.target.value)} required />
      <button disabled={busy}>{busy ? 'Logging in...' : 'Log in'}</button>
      {err && <p className="err">{err}</p>}
    </form>
    </div>
  )
}

export default function App() {
  const [session, setSession] = useState(undefined)
  const [profile, setProfile] = useState(null)
  const [msg, setMsg] = useState('')

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => sub.subscription.unsubscribe()
  }, [])

  const uid = session?.user?.id
  useEffect(() => {
    if (!uid) { setProfile(null); return }
    supabase.from('profiles').select('*').eq('id', uid).single().then(({ data }) => {
      if (!data || !data.active) {
        setMsg('This account is not active. Please contact the admin.')
        supabase.auth.signOut()
      } else setProfile(data)
    })
  }, [uid])

  if (session === undefined || (session && !profile)) return <p className="center">Loading...</p>
  if (!session) return <Login msg={msg} />

  // Re-reads the signed-in profile, e.g. after the employee edits their own details.
  const reloadProfile = async () => {
    const { data } = await supabase.from('profiles').select('*').eq('id', uid).single()
    if (data) setProfile(data)
  }

  return <Shell profile={profile} reloadProfile={reloadProfile} />
}

// Logged-in layout: top bar (logo + user) across the page, sidebar menu on the left, page on the right.
// On phones the sidebar turns into a menu row under the top bar (see styles.css).
function Shell({ profile, reloadProfile }) {
  const admin = profile.role === 'admin'
  const photoUrl = usePhotoUrl(profile.photo_path)
  const tabs = admin ? ADMIN_TABS : EMPLOYEE_TABS
  const [tab, setTab] = useState(tabs[0][0])
  const go = (k) => { setTab(k); window.scrollTo(0, 0) }
  const title = tabs.find(([k]) => k === tab)?.[1]

  return (
    <div className="app">
      <header className="topbar">
        <div className="logo-area"><div className="brand-logo"><img src="/Logo-01.png" alt="Carter Finch" /></div></div>
        <div className="user-chip">
          <div className="who">
            <b>{profile.name}</b>
            <small>{profile.employee_id} · {admin ? 'Administrator' : profile.designation || 'Employee'}</small>
          </div>
          <Avatar url={photoUrl} name={profile.name} />
          <button className="sm grey" onClick={() => supabase.auth.signOut()}>Log out</button>
        </div>
      </header>
      <div className="app-body">
        <aside className="sidebar"><Tabs tabs={tabs} tab={tab} setTab={go} /></aside>
        <main>
          <div className="page-top">
            <h1 className="page-title">{title}</h1>
            <div className="crumb">{admin ? 'Admin' : 'Employee'} / <b>{title}</b></div>
          </div>
          {admin ? <Admin tab={tab} setTab={go} /> : <Employee me={profile} tab={tab} setTab={go} reloadProfile={reloadProfile} />}
        </main>
        <Reminders />
      </div>
    </div>
  )
}
