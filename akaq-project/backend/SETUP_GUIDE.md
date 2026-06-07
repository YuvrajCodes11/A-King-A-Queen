# ──────────────────────────────────────────────────────────────
#  A KING & A QUEEN — COMPLETE SETUP GUIDE
#  Read this top to bottom. Do not skip steps.
# ──────────────────────────────────────────────────────────────


═══════════════════════════════════════════════════════════════
 PART 1 — SUPABASE SETUP (you've done step 1, continue here)
═══════════════════════════════════════════════════════════════

You've already:  ✅ Created a Supabase project
                 ✅ Copied URL + anon key into app.js

Now do these in order inside your Supabase dashboard:

─────────────────────────────────────────────────────────────
STEP 2 — RUN THE DATABASE SCHEMA
─────────────────────────────────────────────────────────────
  WHERE:  Supabase Dashboard → SQL Editor (left sidebar, looks like { })
  WHAT:   Open supabase-schema.sql from your project folder
          Copy ALL contents → paste into SQL Editor → click "Run"
  
  ✅ You should see: "Success. No rows returned" or table confirmations
  ❌ If error: check you didn't already run it (run again won't hurt, 
     the CREATE TABLE IF NOT EXISTS handles it)

─────────────────────────────────────────────────────────────
STEP 3 — ENABLE EMAIL AUTH
─────────────────────────────────────────────────────────────
  WHERE:  Supabase Dashboard → Authentication → Providers
  WHAT:   "Email" provider → toggle ON → Save
          (it's usually on by default)

  ALSO:   Authentication → Email Templates
          Customise "Confirm signup" email with your branding (optional)

─────────────────────────────────────────────────────────────
STEP 4 — SET YOUR SITE URL (critical for email links to work)
─────────────────────────────────────────────────────────────
  WHERE:  Authentication → URL Configuration
  
  Site URL:
    • During development:  http://localhost:3000
    • After deploying:     https://your-domain.com
  
  Redirect URLs (add both):
    http://localhost:3000/**
    https://your-domain.com/**

─────────────────────────────────────────────────────────────
STEP 5 — GET YOUR SERVICE ROLE KEY (for backend only)
─────────────────────────────────────────────────────────────
  WHERE:  Supabase Dashboard → Settings (gear icon) → API
  
  You'll see TWO keys:
    anon / public key   → already in app.js (frontend, safe to expose)
    service_role key    → ONLY goes in backend .env (NEVER in frontend)
  
  Copy the service_role key. You'll use it in backend/.env

─────────────────────────────────────────────────────────────
STEP 6 — VERIFY YOUR TABLES EXIST
─────────────────────────────────────────────────────────────
  WHERE:  Table Editor (left sidebar, grid icon)
  
  You should see these tables:
    ✅ profiles
    ✅ categories  (with 12 rows of sample data)
    ✅ products    (with 8 rows of sample data)
    ✅ cart_items
    ✅ wishlists
    ✅ orders
    ✅ order_items
    ✅ reviews

─────────────────────────────────────────────────────────────
STEP 7 — CHECK ROW LEVEL SECURITY IS ON
─────────────────────────────────────────────────────────────
  WHERE:  Table Editor → click any table → "RLS" badge top-right
  WHAT:   Should show "RLS enabled" with your policies listed
  
  If missing: Authentication → Policies → you'll see all policies
  (the schema SQL already created them — just verify they're there)


═══════════════════════════════════════════════════════════════
 PART 2 — FILE STRUCTURE (what goes where)
═══════════════════════════════════════════════════════════════

Your computer should have this structure:

  akaq-project/                    ← root folder
  │
  ├── frontend/                    ← Open THIS folder in VS Code instance #1
  │   ├── index.html               ← main frontend file
  │   └── js/
  │       └── app.js               ← Supabase + frontend logic
  │
  └── backend/                     ← Open THIS folder in VS Code instance #2
      ├── .env                     ← secret keys (NEVER commit to git)
      ├── .env.example             ← safe template to share
      ├── .gitignore
      ├── package.json
      ├── server.js                ← entry point
      ├── config/
      │   ├── supabaseClient.js    ← Supabase admin client
      │   └── razorpayConfig.js    ← Razorpay instance
      ├── middleware/
      │   ├── authMiddleware.js    ← verifies Supabase JWT
      │   └── rateLimiter.js       ← rate limiting
      ├── routes/
      │   └── paymentRoutes.js     ← all /api/* routes
      └── controllers/
          └── paymentController.js ← business logic


═══════════════════════════════════════════════════════════════
 PART 3 — EXTERNAL SERVICES TO ATTACH (with direct links)
═══════════════════════════════════════════════════════════════

  1. SUPABASE (database + auth)
     Link:    https://supabase.com/dashboard
     What:    Your project is here. All tables, auth, API keys.
     Get:     Project URL, anon key, service_role key

  2. RAZORPAY (payments)
     Link:    https://dashboard.razorpay.com/app/keys
     What:    Payment gateway for India
     Get:     Key ID (rzp_test_xxx) + Key Secret
     Note:    Use TEST keys during dev, LIVE keys for production
     Docs:    https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/

  3. NETLIFY (frontend hosting — free)
  Netlify hosts your frontend for free. No configuration needed — just drag and drop.
     Link:    https://app.netlify.com
     What:    Drag-and-drop your /frontend folder to deploy
     Get:     Your live URL (e.g. akaq.netlify.app)
     Docs:    https://docs.netlify.com/site-deploys/create-deploys/

  4. RENDER (backend hosting — free tier)
     Link:    https://dashboard.render.com
     What:    Hosts your Node.js backend 24/7
     Get:     Your backend URL (e.g. akaq-api.onrender.com)
     Docs:    https://render.com/docs/web-services

  5. GOOGLE FONTS (already loaded via CDN in index.html)
     Link:    https://fonts.google.com
     What:    Cormorant Garamond, Playfair Display, Bebas Neue,
              Rajdhani, DM Sans — all already in your <head>
     Action:  Nothing needed, already wired up ✅

  6. RAZORPAY CHECKOUT JS (already in index.html)
     Link:    https://checkout.razorpay.com/v1/checkout.js
     What:    Payment popup script
     Action:  Already in your <head> ✅

  7. SUPABASE JS (already in index.html)
     Link:    https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2
     Action:  Already in your <head> ✅


═══════════════════════════════════════════════════════════════
 PART 4 — STEP-BY-STEP CONNECTION (frontend ↔ backend ↔ DB)
═══════════════════════════════════════════════════════════════

STEP A — Wire frontend to Supabase directly (already done)
  File:    frontend/js/app.js
  Change:  SUPABASE_URL and SUPABASE_ANON_KEY  ← you did this ✅
  
  This lets the frontend:
    • Sign up / log in users (Supabase Auth)
    • Read product/category data (public RLS policy)
    • Store cart/wishlist (user-scoped RLS policy)

STEP B — Wire frontend to YOUR backend
  File:    frontend/js/app.js
  Find:    const BACKEND_URL = 'http://localhost:4000'  (add this line)
  
  When calling checkout:
    const res = await fetch(`${BACKEND_URL}/api/create-order`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${(await db.auth.getSession()).data.session.access_token}`
      },
      body: JSON.stringify({ address_id: selectedAddressId })
    });
  
  Change BACKEND_URL to your Render URL after deployment.

STEP C — Wire backend to Supabase (service role)
  File:    backend/.env
  Add:     SUPABASE_URL=https://yourproject.supabase.co
           SUPABASE_SERVICE_ROLE_KEY=eyJ...your service key...
  
  The backend uses the service_role key to:
    • Bypass RLS (read anyone's cart)
    • Write orders securely
    • Verify JWT tokens

STEP D — Wire backend to Razorpay
  File:    backend/.env
  Add:     RAZORPAY_KEY_ID=rzp_test_xxx
           RAZORPAY_KEY_SECRET=your_secret_here
  
  Frontend ALSO needs the Key ID (NOT the secret):
  File:    frontend/js/app.js
  Change:  const RAZORPAY_KEY = 'rzp_test_xxx'

STEP E — Set CORS so frontend can call backend
  File:    backend/server.js
  The CORS config already whitelists your frontend URL.
  Add your Netlify URL to the allowed origins list.

STEP F — Test locally end-to-end
  Terminal 1 (frontend):   cd frontend && npx serve . -p 3000
  Terminal 2 (backend):    cd backend && npm run dev
  
  Try: Sign up → Add to cart → Checkout → Payment modal

STEP G — Deploy
  Frontend → Netlify:   Drag frontend/ folder to netlify.com/drop
  Backend  → Render:    Connect GitHub repo, set /backend as root,
                        add all .env vars in Render dashboard

STEP H — Update URLs for production
  backend/.env:          FRONTEND_URL=https://your-site.netlify.app
  frontend/js/app.js:    BACKEND_URL=https://your-api.onrender.com
  Supabase dashboard:    Add https://your-site.netlify.app to redirect URLs


═══════════════════════════════════════════════════════════════
 PART 5 — VS CODE SETUP
═══════════════════════════════════════════════════════════════

RECOMMENDED EXTENSIONS (install in VS Code):
  • ESLint                 (code quality)
  • Prettier               (auto-formatting)
  • DotENV                 (highlights .env files)
  • Thunder Client         (test API endpoints inside VS Code)
  • GitLens                (git history)
  • Auto Rename Tag        (for editing HTML)

OPEN TWO SEPARATE VS CODE WINDOWS:
  Window 1:  File → Open Folder → select /frontend
  Window 2:  File → Open Folder → select /backend

  Or use VS Code Workspaces to open both at once:
  File → Add Folder to Workspace → add both folders

TERMINAL COMMANDS:
  Frontend (just open index.html — no install needed)
    Option A: Right-click index.html → Open with Live Server (extension)
    Option B: npx serve . -p 3000
  
  Backend:
    cd backend
    npm install
    npm run dev    ← starts with nodemon (auto-restart on save)
