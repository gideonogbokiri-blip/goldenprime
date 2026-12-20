require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const { setupSwagger } = require('./config/swagger');
const authRoutes = require('./routes/auth');
const walletRoutes = require('./routes/wallet');
const cryptoRoutes = require('./routes/crypto');
const tradingRoutes = require('./routes/trading');
const kycRoutes = require('./routes/kyc');
const depositRoutes = require('./routes/deposit');
const preorderRoutes = require('./routes/preorder');
const p2pRoutes = require('./routes/p2pTrading');
const adminRoutes = require('./routes/admin');
const chatRoutes = require('./routes/chat');
const settingsRoutes = require('./routes/settings');
const errorHandler = require('./middleware/errorHandler');

const app = express();

// Vercel terminates TLS in front of the function, so the real client IP only
// arrives in X-Forwarded-For. Without this, express-rate-limit sees the proxy
// IP for every visitor and the ENTIRE customer base shares one request budget.
app.set('trust proxy', 1);

app.use(helmet({ contentSecurityPolicy: false }));

// FRONTEND_URL may hold several comma-separated origins.
const allowedOrigins = (process.env.FRONTEND_URL || 'http://localhost:3000')
  .split(',').map((o) => o.trim()).filter(Boolean);

app.use(cors({
  origin(origin, callback) {
    // No origin header: mobile apps, curl, server-to-server.
    if (!origin) return callback(null, true);
    if (allowedOrigins.includes(origin)) return callback(null, true);
    // Vercel preview/production URLs change with every deployment, and a
    // frontend served from an unlisted URL can't call the API at all.
    if (/^https:\/\/[a-z0-9-]+\.vercel\.app$/.test(origin)) return callback(null, true);
    return callback(null, false);
  },
  credentials: true,
}));
app.use(express.json({ limit: '8mb' })); // payment slips/KYC docs arrive as base64 images

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  // One active user can spend a few hundred requests per 15 min (dashboard,
  // wallet, chat polling), and mobile carriers put many customers behind one
  // IP (CGNAT), so 200 was far too tight and locked people out of signup.
  max: 1000,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests, please try again later.' },
});
app.use('/api/', limiter);

setupSwagger(app);

app.use('/api/auth', authRoutes);
app.use('/api/wallet', walletRoutes);
app.use('/api/crypto', cryptoRoutes);
app.use('/api/trading', tradingRoutes);
app.use('/api/kyc', kycRoutes);
app.use('/api/deposits', depositRoutes);
app.use('/api/gold', preorderRoutes);
app.use('/api/p2p', p2pRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/chat', chatRoutes);
app.use('/api/settings', settingsRoutes);

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString(), environment: process.env.NODE_ENV || 'development' });
});

app.use(errorHandler);

const PORT = process.env.PORT || 5000;

if (!process.env.VERCEL) {
  app.listen(PORT, () => {
    console.log(`GoldenPrime API running on port ${PORT}`);
  });
}

module.exports = app;
