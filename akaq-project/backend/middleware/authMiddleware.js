// middleware/authMiddleware.js
// ─────────────────────────────────────────────────────────────
// Extracts and verifies Supabase JWT from Authorization header.
// Attaches verified user to req.user on success.
// Rejects with 401 on any failure.
// ─────────────────────────────────────────────────────────────

const supabase = require('../config/supabaseClient');

const authMiddleware = async (req, res, next) => {
  try {
    // 1. Extract token from Authorization header
    const authHeader = req.headers['authorization'];

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({
        success: false,
        error: 'Missing or malformed Authorization header. Expected: Bearer <token>',
      });
    }

    const token = authHeader.split(' ')[1];

    if (!token) {
      return res.status(401).json({
        success: false,
        error: 'No token provided',
      });
    }

    // 2. Verify token with Supabase — this makes a real network call
    //    to validate the JWT signature and expiry
    const { data, error } = await supabase.auth.getUser(token);

    if (error || !data?.user) {
      console.warn(`[Auth] Invalid token attempt: ${error?.message || 'No user returned'}`);
      return res.status(401).json({
        success: false,
        error: 'Invalid or expired token. Please log in again.',
      });
    }

    // 3. Attach verified user to request — controllers can trust this
    req.user = data.user;
    req.token = token;

    next();
  } catch (err) {
    console.error('[Auth] Unexpected error in authMiddleware:', err.message);
    return res.status(500).json({
      success: false,
      error: 'Authentication service error',
    });
  }
};

module.exports = authMiddleware;
