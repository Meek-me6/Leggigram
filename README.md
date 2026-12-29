# 🌸 Leggigram

A social media platform built for the girls of a Ghanaian high school. Post gists, scoop the administration, follow trends, and stay up with the news — all in one clean, girlish space.

---

## ✨ Features

| Section | What it does |
|---|---|
| **Campus Gist** | Share gossip and gists going around campus |
| **Scoop** | Administration news delivered in poetic form |
| **Trendz** | Curated links + posts about TikTok, IG, and internet trends |
| **News** | Campus news (manual posts) + Ghana & world news via GNews API |

**Roles:**
- `viewer` — can like, comment, and react (all students by default)
- `poster` — can create posts and manage Trendz items
- `admin` — poster + can manage all users and assign roles

---

## 🛠 Tech Stack

- **React 19 + TypeScript** via Vite
- **Tailwind CSS v4** — pink/purple girlish theme
- **Supabase** — PostgreSQL database + storage for images
- **GNews API** — Ghana & world news feed

---

## 🚀 Getting Started

### 1. Set up Supabase

1. Go to [supabase.com](https://supabase.com) and create a new project.
2. Open **SQL Editor → New Query**.
3. Paste the contents of `supabase/schema.sql` and run it.
4. Go to **Storage → New Bucket**, create a bucket named `post-images` and set it to **Public**.
5. Run `supabase/trendz.sql` and `supabase/trends-cache.sql` in the SQL Editor as well (Trendz page leaderboard + shared trends cache).
6. Deploy the `trends` edge function that builds the Ghana trendz band:
   ```bash
   supabase functions deploy trends
   supabase secrets set GNEWS_API_KEY=your-gnews-key YOUTUBE_API_KEY=your-youtube-key
   ```
   Keys live server-side in the function, not in the browser bundle. YouTube trending needs a free Google Cloud API key (YouTube Data API v3); without it the band still shows GNews + Google Trends.
7. Copy your project URL and anon key from **Settings → API**.

### 2. Configure environment variables

```bash
cp .env.example .env
```

Edit `.env` and fill in:

```env
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_ANON_KEY=your-anon-key

# Optional — get a free key at https://gnews.io
VITE_GNEWS_API_KEY=your-gnews-key
```

### 3. Install and run

```bash
npm install
npm run dev
```

App runs at `http://localhost:5173`.

---

## 👑 Creating the first admin

Since the first admin has to be set manually:

1. Register an account through the app UI.
2. In Supabase → **Table Editor → profiles**, find your username.
3. Change the `role` column from `viewer` to `admin`.

After that, the admin can assign roles to other students from the Admin Panel inside the app.

---

## 📁 Project Structure

```
src/
├── components/
│   ├── PostCard.tsx          # Post with like/comment/react
│   ├── PostFeed.tsx          # Fetches & renders posts for a section
│   ├── CommentDrawer.tsx     # Slide-up comment sheet
│   ├── CreatePostModal.tsx   # Post creation form (poster/admin only)
│   ├── AddTrendzModal.tsx    # Add curated trend links
│   ├── AutoTrends.tsx       # Ghana trends band (edge-function backed)
│   └── ProtectedRoute.tsx   # Auth guard
├── contexts/
│   └── AuthContext.tsx       # Session, sign in/up/out
├── layouts/
│   └── AppLayout.tsx         # Sidebar + mobile header
├── lib/
│   ├── supabase.ts           # Supabase client
│   ├── database.types.ts     # App-level TypeScript types
│   └── utils.ts              # cn() helper
├── pages/
│   ├── AuthPage.tsx          # Login + Register
│   ├── CampusGistPage.tsx
│   ├── ScoopPage.tsx
│   ├── TrendzPage.tsx
│   ├── NewsPage.tsx
│   └── AdminPage.tsx
└── App.tsx                   # Router
supabase/
├── schema.sql                # Full DB schema + RLS + RPCs
├── trendz.sql                # Trendz backend (trending_posts RPC)
├── trends-cache.sql          # Shared cache table for the trends edge function
└── functions/
    └── trends/index.ts       # GNews + Google Trends + YouTube GH aggregator
```

---

## 🎨 Theme

Soft pinks (`brand`) and purples (`accent`) throughout. Custom scrollbars, glassmorphism cards, gradient buttons — clean and matured but unmistakably feminine.
