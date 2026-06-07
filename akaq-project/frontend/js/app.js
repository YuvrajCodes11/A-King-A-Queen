// ============================================
// A KING & A QUEEN — Core App Layer
// js/app.js — Supabase + State + API
// ============================================

// ─── CONFIGURATION ───────────────────────────
// Replace with your actual Supabase project values
const SUPABASE_URL = 'https://qqrjerykytxxsgjgeqfc.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InFxcmplcnlreXR4eHNnamdlcWZjIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzQ3MTMzOTYsImV4cCI6MjA5MDI4OTM5Nn0.pBiM4KNY3QyJwQuky4OO-hv8ytJODFOf11TtC0b7Mto';
const RAZORPAY_KEY = 'rzp_test_SXL8pztybu0Xxu'; 
const BACKEND_URL = 'https://akaq-backend.onrender.com';

// ─── SUPABASE CLIENT ─────────────────────────
const { createClient } = supabase;
const db = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// ─── APP STATE ───────────────────────────────
const State = {
  // currentSide: localStorage.getItem('akaq_side') || 'king',
  currentSide: sessionStorage.getItem('akaq_side') || null,
  user: null,
  cart: [],       // { product, quantity, size, color }
  wishlist: [],   // product ids
  products: { king: [], queen: [] },
  categories: { king: [], queen: [] },
  currentProduct: null,
  orders: [],
  isLoading: false,

  setSide(side) {
    this.currentSide = side;
    localStorage.setItem('akaq_side', side);
    // document.dispatchEvent(new CustomEvent('sideChanged', { detail: side }));
    document.dispatchEvent(new CustomEvent('sideChanged', { detail: side }));

  },

  setUser(user) {
    this.user = user;
    document.dispatchEvent(new CustomEvent('authChanged', { detail: user }));
  },

  get cartCount() {
    return this.cart.reduce((sum, item) => sum + item.quantity, 0);
  },

  get cartTotal() {
    return this.cart.reduce((sum, item) => sum + (item.product.price * item.quantity), 0);
  }
};

// ─── AUTH ────────────────────────────────────
const Auth = {
  async init() {
    const { data: { session } } = await db.auth.getSession();
    if (session?.user) {
      State.setUser(session.user);
      await Cart.loadFromDB();
      await Wishlist.loadFromDB();
    }

    db.auth.onAuthStateChange(async (event, session) => {
      if (event === 'SIGNED_IN') {
        State.setUser(session.user);
        await Cart.mergeLocalWithDB();
        await Wishlist.loadFromDB();
      } else if (event === 'SIGNED_OUT') {
        State.setUser(null);
        Cart.loadFromLocal();
        State.wishlist = [];
      }
    });
  },

  async signUp(email, password, fullName) {
    const { data, error } = await db.auth.signUp({
      email, password,
      options: { data: { full_name: fullName } }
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
      redirectTo: `${window.location.origin}/pages/reset-password.html`
    });
    if (error) throw error;
  }
};

// ─── PRODUCTS API ─────────────────────────────
const Products = {
  async fetchBySide(side, { limit = 20, featured = false, category = null } = {}) {
    let query = db.from('products').select('*, categories(name, slug)').eq('side', side).order('created_at', { ascending: false });
    if (featured) query = query.eq('is_featured', true);
    if (category) query = query.eq('category_id', category);
    if (limit) query = query.limit(limit);
    const { data, error } = await query;
    if (error) throw error;
    State.products[side] = data || [];
    return data || [];
  },

  async fetchById(id) {
    const { data, error } = await db.from('products').select('*, categories(name, slug)').eq('id', id).single();
    if (error) throw error;
    return data;
  },

  async fetchBySlug(slug) {
    const { data, error } = await db.from('products').select('*, categories(name, slug)').eq('slug', slug).single();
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
    const { data, error } = await db.from('categories')
      .select('*')
      .or(`side.eq.${side},side.eq.both`)
      .order('display_order');
    if (error) throw error;
    State.categories[side] = data || [];
    return data || [];
  }
};

// ─── CART ─────────────────────────────────────
const Cart = {
  // Load from Supabase (logged in)
  async loadFromDB() {
    if (!State.user) return;
    const { data, error } = await db
      .from('cart_items')
      .select('*, products(*)')
      .eq('user_id', State.user.id);
    if (error) throw error;
    State.cart = (data || []).map(item => ({
      id: item.id,
      product: item.products,
      quantity: item.quantity,
      size: item.size,
      color: item.color
    }));
    Cart.updateUI();
  },

  // Load from localStorage (guest)
  loadFromLocal() {
    const stored = localStorage.getItem('akaq_cart');
    State.cart = stored ? JSON.parse(stored) : [];
    Cart.updateUI();
  },

  // Merge guest cart into DB cart on login
  async mergeLocalWithDB() {
    const local = JSON.parse(localStorage.getItem('akaq_cart') || '[]');
    for (const item of local) {
      await Cart.add(item.product.id, item.quantity, item.size, item.color);
    }
    localStorage.removeItem('akaq_cart');
    await Cart.loadFromDB();
  },

  saveLocal() {
    localStorage.setItem('akaq_cart', JSON.stringify(State.cart));
  },

  async add(productId, quantity = 1, size = null, color = null) {
    // Find product
    let product = [...State.products.king, ...State.products.queen].find(p => p.id === productId);
    if (!product) product = await Products.fetchById(productId);

    if (State.user) {
      const { error } = await db.from('cart_items').upsert({
        user_id: State.user.id,
        product_id: productId,
        quantity,
        size,
        color
      }, { onConflict: 'user_id,product_id,size,color', ignoreDuplicates: false });
      if (error) throw error;
      await Cart.loadFromDB();
    } else {
      const existing = State.cart.find(i => i.product.id === productId && i.size === size);
      if (existing) {
        existing.quantity += quantity;
      } else {
        State.cart.push({ product, quantity, size, color });
      }
      Cart.saveLocal();
      Cart.updateUI();
    }
  },

  async remove(cartItemId, productId = null) {
    if (State.user) {
      await db.from('cart_items').delete().eq('id', cartItemId);
      await Cart.loadFromDB();
    } else {
      State.cart = State.cart.filter(i => i.product.id !== productId);
      Cart.saveLocal();
      Cart.updateUI();
    }
  },

  async updateQuantity(cartItemId, quantity) {
    if (quantity < 1) return;
    if (State.user) {
      await db.from('cart_items').update({ quantity }).eq('id', cartItemId);
      await Cart.loadFromDB();
    } else {
      const item = State.cart.find(i => i.id === cartItemId);
      if (item) item.quantity = quantity;
      Cart.saveLocal();
      Cart.updateUI();
    }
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
    // Update badge
    const badges = document.querySelectorAll('.cart-badge');
    badges.forEach(b => {
      b.textContent = State.cartCount;
      b.style.display = State.cartCount > 0 ? 'flex' : 'none';
    });
    document.dispatchEvent(new CustomEvent('cartUpdated'));
  }
};

// ─── WISHLIST ─────────────────────────────────
const Wishlist = {
  async loadFromDB() {
    if (!State.user) return;
    const { data, error } = await db
      .from('wishlists')
      .select('product_id')
      .eq('user_id', State.user.id);
    if (error) throw error;
    State.wishlist = (data || []).map(w => w.product_id);
    Wishlist.updateUI();
  },

  async toggle(productId) {
    if (!State.user) {
      Modal.show('auth');
      return;
    }
    const isWished = State.wishlist.includes(productId);
    if (isWished) {
      await db.from('wishlists').delete()
        .eq('user_id', State.user.id)
        .eq('product_id', productId);
      State.wishlist = State.wishlist.filter(id => id !== productId);
    } else {
      await db.from('wishlists').insert({ user_id: State.user.id, product_id: productId });
      State.wishlist.push(productId);
    }
    Wishlist.updateUI();
    return !isWished;
  },

  isWished(productId) {
    return State.wishlist.includes(productId);
  },

  updateUI() {
    document.querySelectorAll('[data-wishlist-btn]').forEach(btn => {
      const productId = btn.dataset.productId;
      btn.classList.toggle('wished', Wishlist.isWished(productId));
    });
  }
};

// ─── ORDERS ──────────────────────────────────
const Orders = {
  async create(addressId, paymentMethod = 'razorpay') {
    if (!State.user) throw new Error('Must be logged in to order');
    if (State.cart.length === 0) throw new Error('Cart is empty');

    const subtotal = State.cartTotal;
    const shipping = subtotal >= 5000 ? 0 : 199;
    const total = subtotal + shipping;

    // Create order
    const { data: order, error } = await db.from('orders').insert({
      user_id: State.user.id,
      subtotal,
      shipping,
      total,
      address_id: addressId,
      payment_method: paymentMethod,
      status: 'pending',
      payment_status: 'pending'
    }).select().single();

    if (error) throw error;

    // Create order items
    const items = State.cart.map(item => ({
      order_id: order.id,
      product_id: item.product.id,
      product_name: item.product.name,
      product_price: item.product.price,
      quantity: item.quantity,
      size: item.size,
      color: item.color,
      subtotal: item.product.price * item.quantity
    }));

    await db.from('order_items').insert(items);
    return { order, total };
  },

  async confirmPayment(orderId, razorpayPaymentId, razorpayOrderId) {
    const { error } = await db.from('orders').update({
      payment_status: 'paid',
      status: 'confirmed',
      razorpay_payment_id: razorpayPaymentId,
      razorpay_order_id: razorpayOrderId
    }).eq('id', orderId);
    if (error) throw error;
    await Cart.clear();
  },

  async fetchUserOrders() {
    if (!State.user) return [];
    const { data, error } = await db
      .from('orders')
      .select('*, order_items(*, products(name, images))')
      .eq('user_id', State.user.id)
      .order('created_at', { ascending: false });
    if (error) throw error;
    State.orders = data || [];
    return data || [];
  },

  formatStatus(status) {
    const map = {
      pending: '⏳ Pending',
      confirmed: '✅ Confirmed',
      processing: '⚙️ Processing',
      shipped: '🚚 Shipped',
      delivered: '📦 Delivered',
      cancelled: '❌ Cancelled',
      refunded: '↩️ Refunded'
    };
    return map[status] || status;
  }
};

// ─── RAZORPAY CHECKOUT ────────────────────────
const Payment = {
  async initiate(orderId, total, userInfo) {
    return new Promise((resolve, reject) => {
      const options = {
        key: RAZORPAY_KEY,
        amount: total * 100, // in paise
        currency: 'INR',
        name: 'A King & A Queen',
        description: `Order #${orderId}`,
        image: '/favicon.ico',
        handler: async (response) => {
          try {
            await Orders.confirmPayment(orderId, response.razorpay_payment_id, response.razorpay_order_id);
            resolve(response);
          } catch (err) {
            reject(err);
          }
        },
        prefill: {
          name: userInfo.name,
          email: userInfo.email,
          contact: userInfo.phone
        },
        theme: {
          color: State.currentSide === 'king' ? '#c9a84c' : '#c8837a'
        },
        modal: {
          ondismiss: () => reject(new Error('Payment dismissed'))
        }
      };
      const rzp = new Razorpay(options);
      rzp.open();
    });
  }
};

// ─── MODAL MANAGER ────────────────────────────
const Modal = {
  show(type, data = null) {
    document.dispatchEvent(new CustomEvent('showModal', { detail: { type, data } }));
  },
  hide() {
    document.dispatchEvent(new CustomEvent('hideModal'));
  }
};

// ─── TOAST ────────────────────────────────────
const Toast = {
  _timer: null,
  show(message, type = 'info', duration = 3000) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = message;
    el.className = `toast ${State.currentSide}-toast ${type} show`;
    clearTimeout(this._timer);
    this._timer = setTimeout(() => el.classList.remove('show'), duration);
  },
  success(msg) { this.show('✓ ' + msg, 'success'); },
  error(msg)   { this.show('✗ ' + msg, 'error'); },
  info(msg)    { this.show('✦ ' + msg, 'info'); }
};

// ─── UTILS ────────────────────────────────────
const Utils = {
  formatPrice(amount) {
    return '₹' + Number(amount).toLocaleString('en-IN');
  },

  formatDate(dateStr) {
    return new Date(dateStr).toLocaleDateString('en-IN', {
      day: 'numeric', month: 'long', year: 'numeric'
    });
  },

  debounce(fn, delay = 300) {
    let timer;
    return (...args) => {
      clearTimeout(timer);
      timer = setTimeout(() => fn(...args), delay);
    };
  },

  slugify(str) {
    return str.toLowerCase().replace(/\s+/g, '-').replace(/[^\w-]/g, '');
  },

  stars(rating) {
    const full = Math.floor(rating);
    const half = rating % 1 >= 0.5;
    return '★'.repeat(full) + (half ? '½' : '') + '☆'.repeat(5 - full - (half ? 1 : 0));
  }
};

// ─── INIT ─────────────────────────────────────
document.addEventListener('DOMContentLoaded', async () => {
  await Auth.init();
  Cart.loadFromLocal(); // Load guest cart initially
});

// Expose globally
window.AKAQ = { State, Auth, Products, Cart, Wishlist, Orders, Payment, Modal, Toast, Utils, db };
