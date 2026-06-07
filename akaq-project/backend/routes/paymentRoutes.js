// routes/paymentRoutes.js
// ─────────────────────────────────────────────────────────────
// All /api/* routes for A King & A Queen.
// Each protected route requires:
//   1. authMiddleware  — verifies Supabase JWT
//   2. paymentLimiter — rate limits payment endpoints
// ─────────────────────────────────────────────────────────────

const express = require('express');
const router = express.Router();

const authMiddleware = require('../middleware/authMiddleware');
const { paymentLimiter } = require('../middleware/rateLimiter');
const {
  createOrder,
  verifyPayment,
  getUserOrders,
} = require('../controllers/paymentController');

// ── Health check (no auth required) ─────────────────────────
router.get('/health', (req, res) => {
  res.status(200).json({
    success: true,
    message: 'A King & A Queen API is running 👑',
    timestamp: new Date().toISOString(),
    environment: process.env.NODE_ENV,
  });
});

// ── Payment routes (auth + rate limited) ────────────────────

// Create a Razorpay order (fetches cart from DB, calculates total)
router.post('/create-order', authMiddleware, paymentLimiter, createOrder);

// Verify Razorpay payment signature after payment completes
router.post('/verify-payment', authMiddleware, paymentLimiter, verifyPayment);

// Get authenticated user's order history
router.get('/orders', authMiddleware, getUserOrders);

module.exports = router;
