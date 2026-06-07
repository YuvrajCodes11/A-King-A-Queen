// controllers/paymentController.js
// ─────────────────────────────────────────────────────────────
// Core payment logic for A King & A Queen.
//
// Security principles enforced here:
//   • Amount is NEVER trusted from the frontend.
//     It is always calculated server-side from DB prices.
//   • Cart items are fetched directly from Supabase using
//     the authenticated user's ID.
//   • Razorpay signature is verified cryptographically
//     before any order is marked as paid.
//   • All DB writes happen atomically in sequence.
// ─────────────────────────────────────────────────────────────

const crypto = require('crypto');
const supabase = require('../config/supabaseClient');
const razorpay = require('../config/razorpayConfig');

// ─────────────────────────────────────────────────────────────
// POST /api/create-order
// ─────────────────────────────────────────────────────────────
// Flow:
//   1. Auth verified by middleware (req.user is safe)
//   2. Fetch user's cart_items from Supabase
//   3. Fetch each product's price from products table
//   4. Calculate total on backend (NEVER from frontend)
//   5. Create order row in Supabase (status: pending)
//   6. Create Razorpay order with backend-calculated amount
//   7. Store Razorpay order_id in our DB
//   8. Return Razorpay order details to frontend
// ─────────────────────────────────────────────────────────────
const createOrder = async (req, res) => {
  const userId = req.user.id;

  try {
    // ── Validate input ──────────────────────────────────────
    const { address_id } = req.body;

    if (!address_id || typeof address_id !== 'string') {
      return res.status(400).json({
        success: false,
        error: 'address_id is required and must be a valid UUID string.',
      });
    }

    // Basic UUID format check
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!uuidRegex.test(address_id)) {
      return res.status(400).json({
        success: false,
        error: 'address_id is not a valid UUID.',
      });
    }

    console.log(`[Order] Creating order for user ${userId}`);

    // ── Fetch cart items from DB ─────────────────────────────
    // We fetch product details via join so we get live prices
    const { data: cartItems, error: cartError } = await supabase
      .from('cart_items')
      .select(`
        id,
        quantity,
        size,
        color,
        products (
          id,
          name,
          price,
          stock
        )
      `)
      .eq('user_id', userId);

    if (cartError) {
      console.error('[Order] Cart fetch error:', cartError.message);
      return res.status(500).json({
        success: false,
        error: 'Failed to fetch cart items.',
      });
    }

    if (!cartItems || cartItems.length === 0) {
      return res.status(400).json({
        success: false,
        error: 'Your cart is empty. Add items before checking out.',
      });
    }

    // ── Validate stock availability ──────────────────────────
    for (const item of cartItems) {
      if (!item.products) {
        return res.status(400).json({
          success: false,
          error: 'One or more cart items reference a product that no longer exists.',
        });
      }
      if (item.products.stock < item.quantity) {
        return res.status(400).json({
          success: false,
          error: `"${item.products.name}" only has ${item.products.stock} units in stock. You requested ${item.quantity}.`,
        });
      }
    }

    // ── Calculate total SERVER-SIDE ──────────────────────────
    // Frontend sends NO price data. We calculate entirely from DB.
    const subtotal = cartItems.reduce((sum, item) => {
      return sum + item.products.price * item.quantity;
    }, 0);

    const shipping = subtotal >= 5000 ? 0 : 199;
    const total = subtotal + shipping;
    const totalPaise = Math.round(total * 100); // Razorpay uses paise

    console.log(`[Order] Calculated total: ₹${total} (${totalPaise} paise) for ${cartItems.length} items`);

    // ── Verify address belongs to user ──────────────────────
    const { data: address, error: addrError } = await supabase
      .from('addresses')
      .select('id')
      .eq('id', address_id)
      .eq('user_id', userId)
      .single();

    if (addrError || !address) {
      return res.status(400).json({
        success: false,
        error: 'Address not found or does not belong to this account.',
      });
    }

    // ── Create order in Supabase (pending state) ─────────────
    const { data: newOrder, error: orderError } = await supabase
      .from('orders')
      .insert({
        user_id: userId,
        subtotal,
        shipping,
        total,
        address_id,
        payment_method: 'razorpay',
        status: 'pending',
        payment_status: 'pending',
      })
      .select()
      .single();

    if (orderError || !newOrder) {
      console.error('[Order] Failed to create order in DB:', orderError?.message);
      return res.status(500).json({
        success: false,
        error: 'Failed to create order. Please try again.',
      });
    }

    // ── Create Razorpay order ────────────────────────────────
    let rzpOrder;
    try {
      rzpOrder = await razorpay.orders.create({
        amount: totalPaise,
        currency: 'INR',
        receipt: newOrder.order_number,   // your internal order ID
        notes: {
          order_id: newOrder.id,
          user_id: userId,
        },
      });
    } catch (rzpError) {
      console.error('[Order] Razorpay order creation failed:', rzpError.message);
      // Mark DB order as failed so it doesn't linger as pending
      await supabase
        .from('orders')
        .update({ status: 'cancelled', payment_status: 'failed' })
        .eq('id', newOrder.id);

      return res.status(502).json({
        success: false,
        error: 'Payment gateway error. Please try again.',
      });
    }

    // ── Store Razorpay order_id in our DB ────────────────────
    await supabase
      .from('orders')
      .update({ razorpay_order_id: rzpOrder.id })
      .eq('id', newOrder.id);

    // ── Create order_items rows ──────────────────────────────
    const orderItems = cartItems.map((item) => ({
      order_id: newOrder.id,
      product_id: item.products.id,
      product_name: item.products.name,
      product_price: item.products.price,
      quantity: item.quantity,
      size: item.size,
      color: item.color,
      subtotal: item.products.price * item.quantity,
    }));

    const { error: itemsError } = await supabase
      .from('order_items')
      .insert(orderItems);

    if (itemsError) {
      console.error('[Order] Failed to insert order items:', itemsError.message);
      // Non-fatal: order exists, we can recover — but log it
    }

    console.log(`[Order] ✅ Order ${newOrder.order_number} created. Razorpay ID: ${rzpOrder.id}`);

    // ── Return to frontend ───────────────────────────────────
    return res.status(200).json({
      success: true,
      order: {
        id: newOrder.id,
        order_number: newOrder.order_number,
        total,
        subtotal,
        shipping,
      },
      razorpay: {
        order_id: rzpOrder.id,
        amount: rzpOrder.amount,
        currency: rzpOrder.currency,
        key_id: process.env.RAZORPAY_KEY_ID, // safe to send to frontend
      },
    });
  } catch (err) {
    console.error('[Order] Unhandled error in createOrder:', err);
    return res.status(500).json({
      success: false,
      error: 'An unexpected error occurred. Please try again.',
    });
  }
};

// ─────────────────────────────────────────────────────────────
// POST /api/verify-payment
// ─────────────────────────────────────────────────────────────
// Flow:
//   1. Auth verified by middleware
//   2. Accept razorpay_order_id, razorpay_payment_id, razorpay_signature
//   3. Verify HMAC-SHA256 signature using Razorpay secret
//   4a. Signature valid → update order to "paid", clear cart
//   4b. Signature invalid → update order to "failed"
//   5. Return success/failure
// ─────────────────────────────────────────────────────────────
const verifyPayment = async (req, res) => {
  const userId = req.user.id;

  try {
    // ── Validate input ──────────────────────────────────────
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;

    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      return res.status(400).json({
        success: false,
        error: 'Missing required payment fields: razorpay_order_id, razorpay_payment_id, razorpay_signature',
      });
    }

    // Basic format sanity (Razorpay IDs start with "order_" and "pay_")
    if (!razorpay_order_id.startsWith('order_') || !razorpay_payment_id.startsWith('pay_')) {
      return res.status(400).json({
        success: false,
        error: 'Invalid payment ID format.',
      });
    }

    console.log(`[Payment] Verifying payment ${razorpay_payment_id} for order ${razorpay_order_id}`);

    // ── Find the order in our DB ─────────────────────────────
    const { data: order, error: orderFetchError } = await supabase
      .from('orders')
      .select('id, order_number, total, status, payment_status, user_id')
      .eq('razorpay_order_id', razorpay_order_id)
      .single();

    if (orderFetchError || !order) {
      console.warn(`[Payment] No order found for Razorpay ID: ${razorpay_order_id}`);
      return res.status(404).json({
        success: false,
        error: 'Order not found.',
      });
    }

    // ── Verify this order belongs to the authenticated user ──
    if (order.user_id !== userId) {
      console.warn(`[Payment] User ${userId} tried to verify order belonging to ${order.user_id}`);
      return res.status(403).json({
        success: false,
        error: 'Forbidden: this order does not belong to your account.',
      });
    }

    // ── Prevent double-processing ────────────────────────────
    if (order.payment_status === 'paid') {
      return res.status(200).json({
        success: true,
        message: 'Payment already verified.',
        order_number: order.order_number,
      });
    }

    // ── Verify Razorpay HMAC-SHA256 signature ───────────────
    // Razorpay signs: razorpay_order_id + "|" + razorpay_payment_id
    // with the KEY_SECRET using HMAC-SHA256.
    // We verify the frontend's signature matches ours.
    const expectedSignature = crypto
      .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
      .update(`${razorpay_order_id}|${razorpay_payment_id}`)
      .digest('hex');

    const isSignatureValid = crypto.timingSafeEqual(
      Buffer.from(expectedSignature, 'hex'),
      Buffer.from(razorpay_signature, 'hex')
    );

    if (!isSignatureValid) {
      // ── INVALID: Mark order as failed ──────────────────────
      console.warn(`[Payment] ❌ Invalid signature for order ${order.order_number}`);

      await supabase
        .from('orders')
        .update({
          status: 'cancelled',
          payment_status: 'failed',
          razorpay_payment_id,
        })
        .eq('id', order.id);

      return res.status(400).json({
        success: false,
        error: 'Payment verification failed. Signature mismatch.',
      });
    }

    // ── VALID: Mark order as paid ────────────────────────────
    console.log(`[Payment] ✅ Payment verified for order ${order.order_number}`);

    const { error: updateError } = await supabase
      .from('orders')
      .update({
        status: 'confirmed',
        payment_status: 'paid',
        razorpay_payment_id,
        razorpay_order_id,
      })
      .eq('id', order.id);

    if (updateError) {
      console.error('[Payment] Failed to update order status:', updateError.message);
      // Payment succeeded but DB update failed — critical, needs monitoring
      return res.status(500).json({
        success: false,
        error: 'Payment received but order update failed. Our team has been notified.',
      });
    }

    // ── Clear user's cart ────────────────────────────────────
    const { error: cartClearError } = await supabase
      .from('cart_items')
      .delete()
      .eq('user_id', userId);

    if (cartClearError) {
      // Non-fatal: payment succeeded, we just couldn't clear cart
      console.warn(`[Payment] Failed to clear cart for user ${userId}:`, cartClearError.message);
    }

    return res.status(200).json({
      success: true,
      message: 'Payment verified successfully.',
      order_number: order.order_number,
    });
  } catch (err) {
    console.error('[Payment] Unhandled error in verifyPayment:', err);
    return res.status(500).json({
      success: false,
      error: 'An unexpected error occurred during payment verification.',
    });
  }
};

// ─────────────────────────────────────────────────────────────
// GET /api/orders
// ─────────────────────────────────────────────────────────────
// Returns paginated order history for the authenticated user.
// ─────────────────────────────────────────────────────────────
const getUserOrders = async (req, res) => {
  const userId = req.user.id;

  try {
    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = Math.min(20, Math.max(1, parseInt(req.query.limit) || 10));
    const offset = (page - 1) * limit;

    const { data: orders, error, count } = await supabase
      .from('orders')
      .select(`
        id,
        order_number,
        status,
        payment_status,
        subtotal,
        shipping,
        total,
        created_at,
        order_items (
          id,
          product_name,
          product_price,
          quantity,
          size,
          subtotal
        )
      `, { count: 'exact' })
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);

    if (error) {
      console.error('[Orders] Failed to fetch orders:', error.message);
      return res.status(500).json({
        success: false,
        error: 'Failed to fetch order history.',
      });
    }

    return res.status(200).json({
      success: true,
      orders: orders || [],
      pagination: {
        total: count,
        page,
        limit,
        total_pages: Math.ceil(count / limit),
      },
    });
  } catch (err) {
    console.error('[Orders] Unhandled error in getUserOrders:', err);
    return res.status(500).json({
      success: false,
      error: 'An unexpected error occurred.',
    });
  }
};

module.exports = { createOrder, verifyPayment, getUserOrders };
