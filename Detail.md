# HR Attendance - Complete Setup Guide (for beginners)

This guide takes you from zero to a working website, step by step. It costs nothing.
Follow the parts in order. Do not skip. Total time: about 1.5 to 2 hours the first time.

**What you will have at the end**
- Admin login with a dashboard: today's attendance, selfies, employees, leave approval, holiday calendar.
- Employee login (Employee ID + password): selfie attendance, check-out, history, leave requests, profile.
- Works on laptop and mobile. Hosted free on the internet.

**Free tools used:** Node.js (runs the project on your laptop), Supabase (database + login + photo storage), GitHub (stores your code), Vercel (puts the website online).

---

## PART 1 - Install the tools on your laptop

### 1.1 Install Node.js
1. Open https://nodejs.org
2. Click the **LTS** download button and install it (keep clicking Next).
3. Open a terminal:
   - Windows: press the Windows key, type `cmd`, press Enter.
   - Mac: press Cmd+Space, type `Terminal`, press Enter.
4. Type `node -v` and press Enter. You should see a version like `v20.x.x` or higher. If you see "not recognized", close the terminal, open it again and retry. If it still fails, restart the laptop.

### 1.2 (Optional but helpful) Install VS Code
Download from https://code.visualstudio.com. It makes editing files easier. Notepad also works.

### 1.3 Unzip the project
1. Right-click `hr-attendance.zip` and choose Extract All (Windows) or double-click it (Mac).
2. Put the extracted `hr-attendance` folder somewhere easy, like Documents.

### 1.4 Install the project's packages
1. In the terminal, go into the folder. Example for Windows:
   `cd Documents\hr-attendance`
   Example for Mac: `cd Documents/hr-attendance`
2. Type `npm install` and press Enter. Wait 1-2 minutes. Warnings are normal; red "ERR!" lines at the very end are not.

---

## PART 2 - Create the Supabase backend

### 2.1 Create an account and project
1. Open https://supabase.com and click **Start your project**.
2. Sign up (GitHub or email). Verify your email if asked.
3. Click **New project**. If it asks for an organization, create one with any name (choose the **Free** plan).
4. Fill in:
   - **Name:** `hr-attendance`
   - **Database password:** click Generate (or create a strong one). **Save it in a notepad.** You rarely need it, but keep it.
   - **Region:** choose the closest one, for example **South Asia (Mumbai)**.
   - **Plan:** Free.
5. Click **Create new project**. Wait about 2 minutes until the dashboard opens.

### 2.2 Create the tables and rules
1. In the left menu click **SQL Editor**.
2. Click **New query** (or the + button).
3. On your laptop open the file `supabase/schema.sql` from the project folder in Notepad/VS Code. Press Ctrl+A (select all), Ctrl+C (copy).
4. Paste into the Supabase SQL Editor (Ctrl+V).
5. Click **Run** (bottom right). You should see **Success. No rows returned**.
   - If you see "already exists" you ran it twice. That is fine, ignore it.
   - If you see another red error, copy the message and send it to me.
6. Check: left menu **Table Editor** should now show `profiles`, `attendance`, `leave_requests`, `calendar_days`. Left menu **Storage** should show a bucket called `selfies`.
   - If this is an existing project, also run the SQL in `supabase/migrations/20261201_add_leave_rejection_reason.sql` in the SQL Editor. This adds the column used to save admin rejection notes.
   - Existing project: also run `supabase/migrations/20261204_add_employee_dob_department.sql`. This adds the employee Date of birth and Department fields.
   - Existing project: also run `supabase/migrations/20261204_grant_profiles.sql`. This fixes "permission denied for table profiles" when adding or editing an employee.
   - Existing project: also run `supabase/migrations/20261205_add_tasks.sql`. This adds the Work allocation module (tasks).
   - Existing project: also run `supabase/migrations/20261209_add_employee_contact_photo.sql`. This adds the employee Photo and Email fields, and the private `photos` storage bucket.
   - Existing project: then run `supabase/migrations/20261210_employee_self_edit.sql`. This lets employees edit their own name, email, phone, date of birth and photo on the Profile page.
   - Existing project: also run `supabase/migrations/20261207_admin_attendance_entry.sql`. This lets the admin enter or correct check-in / check-out times on the Attendance page (marked "Manual" and kept in a change log).

### 2.3 Turn off public sign-up (important for security)
Only the admin should create accounts.
1. Left menu **Authentication**.
2. Open **Sign In / Providers** (older dashboards: **Providers** or **Settings**).
3. Find **Allow new users to sign up** and switch it **OFF**. Click Save.
   (The names may be slightly different. Look for a "sign up" toggle.)

### 2.4 Create the default admin account
1. Left menu **Authentication > Users**.
2. Click **Add user > Create new user**.
3. Fill in:
   - **Email:** `admin@hr.example.com` (type exactly this)
   - **Password:** choose your default admin password, for example `Admin@12345`. Write it down.
   - Tick **Auto Confirm User**.
4. Click **Create user**.
5. Go to **SQL Editor > New query**, paste this, and click **Run**:

```sql
insert into profiles (id, employee_id, name, role)
select id, 'ADMIN', 'Administrator', 'admin' from auth.users where email = 'admin@hr.example.com';
```
   You should see "Success. 1 row affected" (or similar). Now the admin logs in with Employee ID `ADMIN` and the password from step 3.

### 2.5 Copy your keys
1. Left menu **Project Settings** (gear icon at the bottom) > **API** (or **API Keys**).
2. Copy and save these in a notepad:
   - **Project URL** (looks like `https://abcdxyz.supabase.co`)
   - **anon / public key** (also called **publishable key**). This is safe to be public.
   - **service_role key** (also called **secret key**). This is **SECRET**. Never share it, never put it on GitHub, never send it on WhatsApp.
3. If you see tabs like "Legacy API keys", the `anon` and `service_role` keys are there. If your dashboard only shows "Publishable" and "Secret" keys, use those. Both work.

---

## PART 3 - Run it on your laptop

### 3.1 Create the .env file
1. In the project folder, find the file `.env.example` (hidden files: on Windows turn on View > Show > Hidden items; on Mac press Cmd+Shift+. in Finder).
2. Make a copy and rename the copy to exactly `.env` (no .txt at the end).
3. Open `.env` and fill in the values from step 2.5:

```
VITE_SUPABASE_URL=https://abcdxyz.supabase.co
VITE_SUPABASE_ANON_KEY=paste-your-anon-key-here
SUPABASE_URL=https://abcdxyz.supabase.co
SUPABASE_SERVICE_ROLE_KEY=paste-your-service-role-key-here
```
No spaces around `=`, no quotes.

### 3.2 Start the website
1. In the terminal (inside the project folder) type: `npm run dev`
2. It prints `http://localhost:5173`. Open that in Chrome.
3. Log in: Employee ID `ADMIN`, password from step 2.4.
4. Go to the **Account** tab and change the default password now.

You will see the admin dashboard. The Dashboard, Attendance, Leaves and Calendar tabs work now.

**Important limitation:** the **Add employee** button needs the server function in the `api` folder, which only runs on Vercel. It will say "Server function not reachable" on your laptop. This is expected. Continue to Part 4 and Part 5, then create employees on the live site.

To stop the website on your laptop press Ctrl+C in the terminal.

---

## PART 4 - Put the code on GitHub

### 4.1 Create a GitHub account
Open https://github.com and sign up (free). Verify your email.

### 4.2 Create a repository
1. Click the **+** at the top right > **New repository**.
2. **Repository name:** `hr-attendance`.
3. Choose **Private**.
4. Do NOT tick "Add a README". Click **Create repository**.

### 4.3 Upload the files (no Git commands needed)
1. On the new empty repository page click **uploading an existing file**.
2. Open your `hr-attendance` folder on the laptop. Select these and drag them into the browser:
   - folders: `api`, `src`, `supabase`
   - files: `index.html`, `package.json`, `vite.config.js`, `.gitignore`, `.env.example`, `Detail.md`
3. **Do NOT upload:** `.env` (has your secret key), `node_modules`, `dist`.
4. Wait for the upload, scroll down and click **Commit changes**.
5. Check the repository page: you should see `api`, `src`, `supabase` folders and the files. Click into `src` to confirm the files uploaded. If a folder is missing, use **Add file > Upload files** and upload it again.

---

## PART 5 - Put the website online with Vercel

### 5.1 Create the account
1. Open https://vercel.com and click **Sign Up**.
2. Choose **Continue with GitHub** and allow access.
3. If asked for a plan, choose **Hobby** (free).

### 5.2 Import the project
1. Click **Add New > Project**.
2. Find `hr-attendance` in the list and click **Import**. (If it isn't listed, click "Adjust GitHub App Permissions" and allow the repository.)
3. **Framework Preset** should say **Vite**. Leave the other settings as they are.

### 5.3 Add the environment variables
Before clicking Deploy, open **Environment Variables** and add these four, one by one (Name, then Value, then **Add**):

| Name | Value |
|---|---|
| `VITE_SUPABASE_URL` | your Project URL |
| `VITE_SUPABASE_ANON_KEY` | your anon/publishable key |
| `SUPABASE_URL` | your Project URL (same again) |
| `SUPABASE_SERVICE_ROLE_KEY` | your service_role/secret key |

### 5.4 Deploy
1. Click **Deploy**. Wait 1-2 minutes.
2. When you see the congratulations screen, click the preview image or **Visit**. Your live address looks like `https://hr-attendance-xxxx.vercel.app`.
3. If you forgot a variable: **Settings > Environment Variables**, add it, then go to **Deployments**, click the three dots on the latest one and choose **Redeploy**. Variables only take effect after a redeploy.

---

## PART 6 - Test everything on the live site

1. Open your Vercel link. Log in as `ADMIN`.
2. **Employees tab > Add employee:** Employee ID `EMP001`, a name, a password like `Welcome123`. Click **Create employee**. You should see "Employee created".
3. **Calendar tab:** open this month, tap a date, choose Holiday, type a title (for example Onam), click Save.
4. Log out. Open the link on your **phone** (Chrome or Safari). Log in with `EMP001` and the password.
5. **Today tab > Open camera.** Allow camera when the browser asks. Take the selfie. You should see "Attendance marked".
6. Log in as `ADMIN` again > **Attendance** tab. EMP001 shows Present with the time. Press **View** to see the selfie.
7. On the phone: **Leave** tab, send a request. As admin: **Leaves** tab > Approve, or choose **Reject**, enter a reason, and confirm. The employee can see the rejection note with the status in **Leave**.

If all seven work, you are done. Give employees the web link, their Employee ID, and their first password. Ask them to change it in **Profile**.
Tip: on the phone, open the browser menu and choose **Add to Home screen** so it opens like an app.

---

## How it works (so you can explain or change it)

- **Employee ID login:** the app turns `EMP001` into the hidden email `emp001@hr.example.com` for Supabase. Nobody sees or uses that email.
- **Time cannot be faked:** attendance time is saved by the database, not the phone.
- **One attendance per day:** a second try shows "Attendance already marked today".
- **Selfies** are stored privately. An employee can only upload to their own folder. Only the admin can view everyone's selfies.
- **Days off:** every Sunday is off by default. In the Calendar you can mark Holiday, Half day, Event, or "Working day" (to make a Sunday a working day). Time zone is India (IST).
- **Absent** is worked out automatically: working day, no attendance, no approved leave.
- **Disable** an employee (Employees tab) when they leave. They cannot log in or mark attendance, and their history is kept.

### Folder map
```
hr-attendance/
  api/admin-users.js     server function: create employee, reset password (uses the secret key)
  supabase/schema.sql    database tables and security rules
  src/App.jsx            login and screen switching
  src/Admin.jsx          all admin screens
  src/Employee.jsx       all employee screens
  src/Shared.jsx         small shared pieces (tabs, change password, selfie viewer)
  src/supabase.js        connection and date helpers
  src/styles.css         colours and layout
```

---

## Troubleshooting

| Problem | Fix |
|---|---|
| `npm` or `node` "not recognized" | Close and reopen the terminal. Reinstall Node.js if needed. |
| Blank white page on laptop or Vercel | The `.env` / Vercel variables are missing or wrong. On Vercel, fix them, then Redeploy. |
| "Wrong Employee ID or password" for ADMIN | Check the email is exactly `admin@hr.example.com` in Supabase Users, and you ran the SQL in step 2.4. Reset the password from Authentication > Users if needed. |
| After login you see "Loading..." forever or get logged out | The admin row is missing in `profiles`. Run the SQL from step 2.4 again. |
| "Server function not reachable" | You are on localhost. Use the Vercel link for adding employees. |
| "Admins only" when adding an employee | You are not logged in as admin, or the admin row is missing in `profiles`. |
| "That Employee ID already exists" | Use a different ID. If you deleted the person earlier, remove the old user in Supabase Authentication > Users first. |
| Camera does not open | Use the https Vercel link (not an http address). Allow camera in the browser's site settings. Close other apps using the camera. |
| "new row violates row-level security policy" | `schema.sql` did not run fully. Run it again on a fresh project, or send me the error. |
| Employee cannot see data | They must log in with their Employee ID, not an email. |

---

## Good to know (free plan limits)

- **Supabase free:** 500 MB database, 1 GB file storage. Each selfie is about 40 KB, so 20 employees use about 300 MB per year. In the Supabase **Storage > selfies** area, delete old folders after 2-3 months if space runs low.
- **Supabase pauses** a free project after 7 days with no use. Daily attendance keeps it awake. If it ever pauses, press **Restore** in the dashboard.
- **Vercel free (Hobby)** is meant for personal or non-commercial use. An internal office tool is normally fine; check Vercel's terms if you plan to sell this as a product.
- **Backups:** the free plan has no automatic backups you can restore. Once a month, in Table Editor, export `attendance` as CSV and keep it.
- A selfie shows a photo was taken, not who it is. The admin can check selfies. Add face matching later if needed.

## Ideas for later
Monthly attendance report to Excel, late-arrival marking after a set time, GPS location check, leave balance per employee, email or WhatsApp alerts. Ask me and we will add them one at a time.

## Changing the code later
Edit a file on your laptop, test with `npm run dev`, then upload the changed file to GitHub (open the file on GitHub, click the pencil icon, paste, Commit). Vercel redeploys by itself in about a minute.
