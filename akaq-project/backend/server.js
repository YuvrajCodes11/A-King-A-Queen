// server.js
// ─────────────────────────────────────────────────────────────
// A King & A Queen — Production Backend
// Entry point: Express server with security, CORS, logging,
// rate limiting, and modular routes.
// ─────────────────────────────────────────────────────────────

require('dotenv').config();

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');

const { generalLimiter } = require('./middleware/rateLimiter');
const paymentRoutes = require('./routes/paymentRoutes');

const app = express();
const PORT = process.env.PORT || 4000;

// ── 1. CORS ──────────────────────────────────────────────────
// Only allow requests from your frontend domain.
// Add your Netlify URL to FRONTEND_URL in .env
const allowedOrigins = [
  process.env.FRONTEND_URL || 'http://localhost:3000',
  'http://localhost:3000',
  'http://localhost:5500',  // VS Code Live Server
  'http://127.0.0.1:5500',
];

// Add any extra origins from env (comma-separated)
if (process.env.EXTRA_ORIGINS) {
  allowedOrigins.push(...process.env.EXTRA_ORIGINS.split(',').map((o) => o.trim()));
}

app.use(
  cors({
    origin: (origin, callback) => {
      // Allow requests with no origin (Postman, curl, server-to-server)
      if (!origin) return callback(null, true);

      if (allowedOrigins.includes(origin)) {
        return callback(null, true);
      }

      console.warn(`[CORS] Blocked request from: ${origin}`);
      callback(new Error(`CORS policy: ${origin} is not allowed.`));
    },
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    credentials: true,
  })
);

// ── 2. Security headers (Helmet) ─────────────────────────────
// Sets X-Frame-Options, X-Content-Type-Options, etc.
app.use(helmet());

// ── 3. Request logging (Morgan) ──────────────────────────────
// 'combined' = Apache-style logs (good for production)
// 'dev' = colourful, concise (good for development)
const logFormat = process.env.NODE_ENV === 'production' ? 'combined' : 'dev';
app.use(morgan(logFormat));

// ── 4. Parse JSON bodies ─────────────────────────────────────
app.use(express.json({ limit: '10kb' })); // Reject huge payloads

// ── 5. Global rate limiting ──────────────────────────────────
app.use('/api', generalLimiter);

// ── 6. Routes ────────────────────────────────────────────────
app.use('/api', paymentRoutes);

// ── 7. Root health check ─────────────────────────────────────
app.get('/', (req, res) => {
  res.json({
    name: 'A King & A Queen API',
    status: 'online',
    version: '1.0.0',
  });
});

// ── 8. 404 handler ───────────────────────────────────────────
app.use((req, res) => {
  res.status(404).json({
    success: false,
    error: `Route ${req.method} ${req.path} not found.`,
  });
});

// ── 9. Global error handler ──────────────────────────────────
// Catches any error thrown by routes/middleware
app.use((err, req, res, next) => {
  // Handle CORS errors specifically
  if (err.message && err.message.startsWith('CORS policy')) {
    return res.status(403).json({
      success: false,
      error: err.message,
    });
  }

  console.error('[Server] Unhandled error:', err.stack || err.message);

  const statusCode = err.statusCode || err.status || 500;
  const message =
    process.env.NODE_ENV === 'production'
      ? 'An internal server error occurred.'
      : err.message;

  res.status(statusCode).json({
    success: false,
    error: message,
  });
});

// ── 10. Start server ─────────────────────────────────────────
app.listen(PORT, () => {
  console.log('');
  console.log('  👑 A King & A Queen API');
  console.log(`  🚀 Running on port ${PORT}`);
  console.log(`  🌍 Environment: ${process.env.NODE_ENV || 'development'}`);
  console.log(`  ✅ Allowed origins: ${allowedOrigins.join(', ')}`);
  console.log('');
});

module.exports = app;
