// config/razorpayConfig.js
// ─────────────────────────────────────────────────────────────
// Razorpay instance — uses KEY_ID + KEY_SECRET from .env.
// Never hardcode these values.
// ─────────────────────────────────────────────────────────────

const Razorpay = require('razorpay');

const keyId = process.env.RAZORPAY_KEY_ID;
const keySecret = process.env.RAZORPAY_KEY_SECRET;

if (!keyId || !keySecret) {
  console.error('❌ Missing RAZORPAY_KEY_ID or RAZORPAY_KEY_SECRET in .env');
  process.exit(1);
}

const razorpay = new Razorpay({
  key_id: keyId,
  key_secret: keySecret,
});

module.exports = razorpay;
