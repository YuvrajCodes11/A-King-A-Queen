// js/app.js
// ─────────────────────────────────────────────────────────────
// A King & A Queen — Frontend Application Layer
// Handles: Supabase client, Auth, Cart, Wishlist, Orders,
//          Backend API calls (create-order, verify-payment)
// ─────────────────────────────────────────────────────────────

// ══════════════════════════════════════════════════════════════
//  CONFIGURATION  ← replace these 3 values
// ══════════════════════════════════════════════════════════════
const SUPABASE_URL     = 'https://YOUR_PROJECT.supabase.co';   // ← your Supabase URL
const SUPABASE_ANON_KEY = 'YOUR_ANON_KEY';                     // ← your anon/public key
const RAZORPAY_KEY     = 'rzp_test_YOUR_KEY';                  // ← Razorpay Key ID only
const BACKEND_URL      = 'http://localhost:4000';              // ← change to Render URL after deploy

// ══════════════════════════════════════════════════════════════
//  SUPABASE CLIENT
// ══════════════════════════════════════════════════════════════
const { createClient } = supabase;
const db = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { autoRefreshToken: true, persistSession: true },
});

// ══════════════════════════════════════════════════════════════
//  APP STATE
// ══════════════════════════════════════════════════════════════
const State = {
  currentSide: localStorage.getItem('akaq_side') || 'king',
  user: null,
  session: null,
  cart: [],
  wishlist: [],
  products: { king: [], queen: [] },
  categories: { king: [], queen: [] },

  setSide(side) {
    this.currentSide = side;
    localStorage.setItem('akaq_side', side);
    document.dispatchEvent(new CustomEvent('sideChanged', { detail: side }));
  },

  setUser(user, session) {
    this.user = user;
    this.session = session;
    document.dispatchEvent(new CustomEvent('authChanged', { detail: { user, session } }));
  },

  get cartCount() {
    return this.cart.reduce((sum, item) => sum + item.quantity, 0);
  },

  get cartTotal() {
    return this.cart.reduce((sum, item) => sum + item.product.price * item.quantity, 0);
  },
};

// ══════════════════════════════════════════════════════════════
//  AUTH
// ══════════════════════════════════════════════════════════════
const Auth = {
  async init() {
    const { data: { session } } = await db.auth.getSession();
    if (session?.user) {
      State.setUser(session.user, session);
      await Cart.loadFromDB();
      await Wishlist.loadFromDB();
    }

    db.auth.onAuthStateChange(async (event, session) => {
      if (event === 'SIGNED_IN' && session) {
        State.setUser(session.user, session);
        await Cart.mergeLocalWithDB();
        await Wishlist.loadFromDB();
        Cart.updateUI();
      } else if (event === 'SIGNED_OUT') {
        State.setUser(null, null);
        State.cart = [];
        State.wishlist = [];
        Cart.loadFromLocal();
      } else if (event === 'TOKEN_REFRESHED' && session) {
        State.session = session;
      }
    });
  },

  async signUp(email, password, fullName) {
    const { data, error } = await db.auth.signUp({
      email,
      password,
      options: { data: { full_name: fullName } },
    });
    if (error) throw error;
    return data;
  },

  async signIn(email, password) {
    const { data, error } = await db.auth.signInWithPassword({ email, password });
    if (error) throw error;
    return data;
  },

  async signOut() {
    const { error } = await db.auth.signOut();
    if (error) throw error;
  },

  async resetPassword(email) {
    const { error } = await db.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/reset-password.html`,
    });
    if (error) throw error;
  },

  // Get the current session's access token (needed for backend API calls)
  async getToken() {
    const { data: { session } } = await db.auth.getSession();
    return session?.access_token || null;
  },
};

// ══════════════════════════════════════════════════════════════
//  PRODUCTS
// ══════════════════════════════════════════════════════════════
const Products = {
  async fetchBySide(side, { limit = 20, featured = false, category = null } = {}) {
    let query = db
      .from('products')
      .select('*, categories(name, slug)')
      .eq('side', side)
      .order('created_at', { ascending: false });
    if (featured) query = query.eq('is_featured', true);
    if (category) query = query.eq('category_id', category);
    if (limit) query = query.limit(limit);
    const { data, error } = await query;
    if (error) throw error;
    State.products[side] = data || [];
    return data || [];
  },

  async fetchById(id) {
    const { data, error } = await db
      .from('products')
      .select('*, categories(name, slug)')
      .eq('id', id)
      .single();
    if (error) throw error;
    return data;
  },

  async search(query, side = null) {
    let q = db.from('products').select('*').ilike('name', `%${query}%`);
    if (side) q = q.eq('side', side);
    const { data, error } = await q.limit(20);
    if (error) throw error;
    return data || [];
  },

  async fetchCategories(side) {
    const { data, error } = await db
      .from('categories')
      .select('*')
      .or(`side.eq.${side},side.eq.both`)
      .order('display_order');
    if (error) throw error;
    State.categories[side] = data || [];
    return data || [];
  },
};

// ══════════════════════════════════════════════════════════════
//  CART
// ══════════════════════════════════════════════════════════════
const Cart = {
  async loadFromDB() {
    if (!State.user) return;
    const { data, error } = await db
      .from('cart_items')
      .select('*, products(*)')
      .eq('user_id', State.user.id);
    if (error) { console.error('[Cart] Load error:', error.message); return; }
    State.cart = (data || []).map((item) => ({
      id: item.id,
      product: item.products,
      quantity: item.quantity,
      size: item.size,
      color: item.color,
    }));
    Cart.updateUI();
  },

  loadFromLocal() {
    const stored = localStorage.getItem('akaq_cart');
    State.cart = stored ? JSON.parse(stored) : [];
    Cart.updateUI();
  },

  async mergeLocalWithDB() {
    const local = JSON.parse(localStorage.getItem('akaq_cart') || '[]');
    for (const item of local) {
      try {
        await Cart.add(item.product.id, item.quantity, item.size, item.color);
      } catch (e) { /* item may no longer exist */ }
    }
    localStorage.removeItem('akaq_cart');
    await Cart.loadFromDB();
  },

  saveLocal() {
    localStorage.setItem('akaq_cart', JSON.stringify(State.cart));
  },

  async add(productId, quantity = 1, size = null, color = null) {
    let product = [...State.products.king, ...State.products.queen].find((p) => p.id === productId);
    if (!product) product = await Products.fetchById(productId);

    if (State.user) {
      const { error } = await db.from('cart_items').upsert(
        { user_id: State.user.id, product_id: productId, quantity, size, color },
        { onConflict: 'user_id,product_id,size,color' }
      );
      if (error) throw error;
      await Cart.loadFromDB();
    } else {
      const existing = State.cart.find(
        (i) => i.product.id === productId && i.size === size
      );
      if (existing) { existing.quantity += quantity; }
      else { State.cart.push({ product, quantity, size, color }); }
      Cart.saveLocal();
      Cart.updateUI();
    }
  },

  async remove(cartItemId) {
    if (State.user) {
      await db.from('cart_items').delete().eq('id', cartItemId);
      State.cart = State.cart.filter((i) => i.id !== cartItemId);
    } else {
      State.cart = State.cart.filter((i) => i.product.id !== cartItemId);
      Cart.saveLocal();
    }
    Cart.updateUI();
  },

  async updateQuantity(cartItemId, quantity) {
    if (quantity < 1) return;
    if (State.user) {
      await db.from('cart_items').update({ quantity }).eq('id', cartItemId);
      const item = State.cart.find((i) => i.id === cartItemId);
      if (item) item.quantity = quantity;
    } else {
      const item = State.cart.find((i) => i.id === cartItemId);
      if (item) item.quantity = quantity;
      Cart.saveLocal();
    }
    Cart.updateUI();
  },

  async clear() {
    if (State.user) {
      await db.from('cart_items').delete().eq('user_id', State.user.id);
    }
    State.cart = [];
    localStorage.removeItem('akaq_cart');
    Cart.updateUI();
  },

  updateUI() {
    document.querySelectorAll('.cart-badge, .bot-badge').forEach((b) => {
      b.textContent = State.cartCount;
      b.style.display = State.cartCount > 0 ? 'flex' : 'none';
    });
    document.dispatchEvent(new CustomEvent('cartUpdated'));
  },
};

// ══════════════════════════════════════════════════════════════
//  WISHLIST
// ══════════════════════════════════════════════════════════════
const Wishlist = {
  async loadFromDB() {
    if (!State.user) return;
    const { data, error } = await db
      .from('wishlists')
      .select('product_id')
      .eq('user_id', State.user.id);
    if (error) return;
    State.wishlist = (data || []).map((w) => w.product_id);
    Wishlist.updateUI();
  },

  async toggle(productId) {
    if (!State.user) return false;
    const isWished = State.wishlist.includes(productId);
    if (isWished) {
      await db.from('wishlists').delete().eq('user_id', State.user.id).eq('product_id', productId);
      State.wishlist = State.wishlist.filter((id) => id !== productId);
    } else {
      await db.from('wishlists').insert({ user_id: State.user.id, product_id: productId });
      State.wishlist.push(productId);
    }
    Wishlist.updateUI();
    return !isWished;
  },

  isWished: (productId) => State.wishlist.includes(productId),

  updateUI() {
    document.querySelectorAll('[data-wishlist-btn]').forEach((btn) => {
      btn.classList.toggle('wished', Wishlist.isWished(btn.dataset.productId));
    });
  },
};

// ══════════════════════════════════════════════════════════════
//  BACKEND API — PAYMENT FLOW
// ══════════════════════════════════════════════════════════════
const Payment = {
  // Step 1: Call your backend to create a Razorpay order securely
  async createBackendOrder(addressId) {
    const token = await Auth.getToken();
    if (!token) throw new Error('Not authenticated');

    const response = await fetch(`${BACKEND_URL}/api/create-order`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ address_id: addressId }),
    });

    const data = await response.json();
    if (!response.ok || !data.success) {
      throw new Error(data.error || 'Failed to create order');
    }
    return data; // { order, razorpay: { order_id, amount, currency, key_id } }
  },

  // Step 2: Open Razorpay popup and collect payment
  async openRazorpayCheckout(razorpayData, userInfo) {
    return new Promise((resolve, reject) => {
      const options = {
        key: razorpayData.key_id,       // key_id from backend (safe)
        amount: razorpayData.amount,    // in paise, set by backend
        currency: razorpayData.currency,
        order_id: razorpayData.order_id,
        name: 'A King & A Queen',
        description: 'Premium Fashion',
        handler: (response) => resolve(response),
        prefill: {
          name: userInfo.name,
          email: userInfo.email,
          contact: userInfo.phone,
        },
        theme: {
          color: State.currentSide === 'king' ? '#c9a84c' : '#c8837a',
        },
        modal: {
          ondismiss: () => reject(new Error('Payment dismissed by user')),
        },
      };

      const rzp = new window.Razorpay(options);
      rzp.on('payment.failed', (response) => {
        reject(new Error(response.error.description || 'Payment failed'));
      });
      rzp.open();
    });
  },

  // Step 3: Send payment signature to backend for verification
  async verifyWithBackend(razorpay_order_id, razorpay_payment_id, razorpay_signature) {
    const token = await Auth.getToken();
    if (!token) throw new Error('Not authenticated');

    const response = await fetch(`${BACKEND_URL}/api/verify-payment`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        razorpay_order_id,
        razorpay_payment_id,
        razorpay_signature,
      }),
    });

    const data = await response.json();
    if (!response.ok || !data.success) {
      throw new Error(data.error || 'Payment verification failed');
    }
    return data;
  },

  // Full checkout flow: create order → open popup → verify
  async checkout(addressId, userInfo) {
    // 1. Create backend order
    const orderData = await Payment.createBackendOrder(addressId);

    // 2. Open Razorpay
    const rzpResponse = await Payment.openRazorpayCheckout(orderData.razorpay, userInfo);

    // 3. Verify with backend
    const verifyResult = await Payment.verifyWithBackend(
      rzpResponse.razorpay_order_id,
      rzpResponse.razorpay_payment_id,
      rzpResponse.razorpay_signature
    );

    // 4. Clear local cart state
    State.cart = [];
    Cart.updateUI();

    return { order: orderData.order, verification: verifyResult };
  },

  // Fetch user orders from backend
  async fetchOrders(page = 1) {
    const token = await Auth.getToken();
    if (!token) throw new Error('Not authenticated');

    const response = await fetch(`${BACKEND_URL}/api/orders?page=${page}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Failed to fetch orders');
    return data;
  },
};

// ══════════════════════════════════════════════════════════════
//  UTILITIES
// ══════════════════════════════════════════════════════════════
const Utils = {
  formatPrice: (amount) => '₹' + Number(amount).toLocaleString('en-IN'),
  formatDate: (d) => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }),
  debounce(fn, delay = 300) {
    let t;
    return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), delay); };
  },
  stars: (r) => '★'.repeat(Math.floor(r)) + (r % 1 >= 0.5 ? '½' : '') + '☆'.repeat(5 - Math.ceil(r)),
};

// ══════════════════════════════════════════════════════════════
//  INIT
// ══════════════════════════════════════════════════════════════
document.addEventListener('DOMContentLoaded', async () => {
  Cart.loadFromLocal();
  await Auth.init();
});

// ── Expose globally for use in index.html inline scripts ─────
window.AKAQ = { State, Auth, Products, Cart, Wishlist, Payment, Utils, db };
