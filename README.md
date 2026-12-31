# 🌸 Leggigram

A social media platform built for the girls of a Ghanaian high school. Post gists, scoop the administration, follow trends, chat by username, and stay up with the news — all in one clean, girlish space.

---

## ✨ Features

| Section | What it does |
|---|---|
| **Campus Gist** | Share gossip and gists going around campus |
| **Scoop** | Administration news delivered in poetic form (admins only) |
| **Trendz** | Engagement-ranked posts + auto-pulled Ghana trends + curated links |
| **News** | Campus news (manual posts), Ghana news via MyJoyOnline RSS, world news via GNews |
| **Chats** | Private DMs by username: unread badges, typing indicator, edit (15-min window), delete, forward, read receipts, browser notifications |

**Roles:**
- `viewer` — can like, comment, and react (all students by default)
- `poster` — can create posts (Campus Gist / News) and manage Trendz items
- `admin` — poster powers + Scoop posts + pin/delete any post + assign roles

---

## 🔐 How auth works (important)

Leggigram does **not** use Supabase Auth. It has its own account system:

- Accounts live in the `profiles` table; passkeys are stored as bcrypt hashes (`passkey_hash`) and are **never exposed through the API** — the anon role only has column-level `SELECT` grants on the safe profile columns.
- Signing in calls the `sign_in()` RPC, which verifies the passkey server-side and mints a row in the `sessions` table (an opaque UUID token valid for 7 days).
- Every write — posts, likes, reactions, comments, trend items, chat messages, role changes, deletions, read receipts — goes through a `security definer` RPC that resolves the caller from that token (`leggi_session_user()`). There are **no open write policies** on any table, so a leaked anon key cannot forge likes, posts, or admin actions.
- Message reads are also RPC-only: the `messages` table has RLS enabled with no SELECT policy, so private threads cannot be enumerated.
- On boot the client re-verifies its stored token with `current_profile()`, which refreshes the profile (role changes propagate) and signs out expired sessions.
- Resetting a passkey invalidates all of that user's sessions.

---

## 🛠 Tech Stack

- **React 19 + TypeScript (strict)** via Vite
- **Tailwind CSS v4** — pink/purple girlish theme
- **Supabase** — PostgreSQL (RLS + security-definer RPCs) and storage for post images
- **MyJoyOnline RSS** (via rss2json) for Ghana news; **GNews API** for world news and auto trends

---

## 🚀 Getting Started

### 1. Set up Supabase

1. Go to [supabase.com](https://supabase.com) and create a new project.
2. Open **SQL Editor → New Query**.
3. **Fresh project:** paste the contents of `supabase/schema.sql` and run it. This single file creates every table, RPC, policy, grant, the `post-images` storage bucket, and its upload policy — nothing else to run.
   **Existing project** that already ran the earlier migrations (`changes.sql` … `changes5.sql`, `trendz.sql`): run `supabase/changes6.sql` instead. Do **not** re-run `schema.sql` on it.
4. Copy your project URL and anon key from **Settings → API**.

> The `post-images` bucket is public for reads; uploads are restricted to the `posts/` prefix by the `post_images_upload` storage policy. Deleted posts also delete their stored image via `delete_post()`.

### 2. Configure environment variables

```bash
cp .env.example .env
```

Edit `.env` and fill in:

```env
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_ANON_KEY=your-anon-key

# Optional — free key at https://gnews.io
# Powers the News → World tab and Trendz auto trends.
VITE_GNEWS_API_KEY=your-gnews-key
```

`.env` is git-ignored; never commit real keys.

### 3. Install and run

```bash
npm install
npm run dev
```

App runs at `http://localhost:5173`.

Other scripts: `npm run build` (type-check + production build), `npm run lint` (oxlint), `npm run preview`.

---

## 👑 Creating the first admin

Since the first admin has to be set manually:

1. Register an account through the app UI.
2. In Supabase → **Table Editor → profiles**, find your username.
3. Change the `role` column from `viewer` to `admin`.

After that, the admin can assign roles to other students from the Admin Panel inside the app (via the session-verified `set_user_role()` RPC). Admins cannot change their own role.

---

## 🗄 Migrations

| File | Purpose |
|---|---|
| `supabase/schema.sql` | Consolidated final schema — run on fresh projects only |
| `supabase/changes.sql` … `changes5.sql` | Historical incremental migrations (already applied on the live project) |
| `supabase/trendz.sql` | Historical copy of the trending-posts RPC (also included in `schema.sql` and `changes6.sql`) |
| `supabase/changes6.sql` | Security overhaul: column grants, session-verified write/read RPCs, storage policy, validation |

---

## 📁 Project Structure

```
src/
├── components/
│   ├── PostCard.tsx          # Post card: like/react/comment + admin pin/delete
│   ├── PostFeed.tsx          # Fetches & renders a section's posts
│   ├── CommentDrawer.tsx     # Slide-up comment sheet
│   ├── CreatePostModal.tsx   # Post creation form (poster/admin only)
│   ├── AddTrendzModal.tsx    # Add curated trend links
│   ├── AutoTrends.tsx        # GNews-powered Ghana trends band
│   └── ProtectedRoute.tsx    # Auth / admin guard
├── contexts/
│   ├── auth.ts               # Auth context + useAuth() hook
│   └── AuthContext.tsx       # Provider: session boot, sign in/up/out, unread badge
├── layouts/
│   └── AppLayout.tsx         # Sidebar + mobile header
├── lib/
│   ├── supabase.ts           # Supabase client
│   ├── database.types.ts     # App-level TypeScript types
│   └── utils.ts              # cn() helper + client-side image compression
├── pages/
│   ├── AuthPage.tsx          # Login / register / passkey reset
│   ├── CampusGistPage.tsx
│   ├── ScoopPage.tsx
│   ├── TrendzPage.tsx
│   ├── NewsPage.tsx
│   ├── ChatPage.tsx          # DMs: threads, actions, typing, notifications
│   └── AdminPage.tsx         # Role management (admin only)
└── App.tsx                   # Router (Chat/Admin/Trendz/News lazy-loaded)
supabase/
├── schema.sql                # Full consolidated schema (fresh installs)
└── changes*.sql, trendz.sql  # Incremental migrations
```

---

## 🎨 Theme

Soft pinks (`brand`) and purples (`accent`) throughout. Custom scrollbars, glassmorphism cards, gradient buttons — clean and matured but unmistakably feminine.
