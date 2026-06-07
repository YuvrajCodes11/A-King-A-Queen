// middleware/rateLimiter.js
// ─────────────────────────────────────────────────────────────
// Two rate limiters:
//   generalLimiter  — for all routes (100 req/15min per IP)
//   paymentLimiter  — tighter limit on payment endpoints (10/min)
// ─────────────────────────────────────────────────────────────

const rateLimit = require('express-rate-limit');

// General API rate limiter
const generalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100,                  // max 100 requests per window per IP
  standardHeaders: true,     // Return rate limit info in headers
  legacyHeaders: false,
  message: {
    success: false,
    error: 'Too many requests from this IP. Please try again in 15 minutes.',
  },
  handler: (req, res, next, options) => {
    console.warn(`[RateLimit] IP ${req.ip} hit general limit`);
    res.status(429).json(options.message);
  },
});

// Strict limiter for payment endpoints
const paymentLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 10,             // max 10 payment requests per minute per IP
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: 'Too many payment requests. Please wait a moment before trying again.',
  },
  handler: (req, res, next, options) => {
    console.warn(`[RateLimit] IP ${req.ip} hit payment limit`);
    res.status(429).json(options.message);
  },
});

module.exports = { generalLimiter, paymentLimiter };
