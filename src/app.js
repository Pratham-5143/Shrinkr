const path = require('node:path');
const express = require('express');
const helmet = require('helmet');
const { rateLimit } = require('express-rate-limit');
const defaultUrlModel = require('./models/Url');
const { connectDb: defaultConnectDb } = require('./config/database');
const { generateShortCode } = require('./utils/shortCode');
const {
  validateOriginalUrl,
  validateCustomCode,
  isBlockedHostname
} = require('./utils/validation');

const OWNER_ID_PATTERN = /^[a-f0-9]{64}$/;
const MAX_RANDOM_CODE_ATTEMPTS = 5;

function createApp({
  Url = defaultUrlModel,
  connectDb = defaultConnectDb,
  generateCode = generateShortCode
} = {}) {
  const app = express();
  const publicDir = path.join(__dirname, '..', 'public');

  if (process.env.NODE_ENV === 'production') app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(express.json({ limit: '10kb' }));

  const creationLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: {
      success: false,
      error: 'Too many links created. Please wait a little and try again.'
    }
  });

  function getBaseUrl() {
    const configured = process.env.BASE_URL;
    if (!configured && process.env.NODE_ENV === 'production') {
      const error = new Error('BASE_URL must be configured in production.');
      error.status = 503;
      throw error;
    }
    let parsed;
    try {
      parsed = new URL(configured || 'http://localhost:3000');
    } catch {
      const error = new Error('BASE_URL is not a valid URL.');
      error.status = 503;
      throw error;
    }
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) {
      const error = new Error('BASE_URL must be a credential-free HTTP or HTTPS URL.');
      error.status = 503;
      throw error;
    }
    if (parsed.pathname !== '/' || parsed.search || parsed.hash) {
      const error = new Error('BASE_URL must contain only the public origin, without a path or query.');
      error.status = 503;
      throw error;
    }
    if (process.env.NODE_ENV === 'production' &&
        (parsed.protocol !== 'https:' || isBlockedHostname(parsed.hostname))) {
      const error = new Error('Production BASE_URL must be a public HTTPS origin.');
      error.status = 503;
      throw error;
    }
    return parsed;
  }

  function getOwnerId(req, res) {
    const ownerId = req.get('x-owner-id');
    if (typeof ownerId !== 'string' || !OWNER_ID_PATTERN.test(ownerId)) {
      res.status(400).json({ success: false, error: 'A valid browser identifier is required.' });
      return null;
    }
    return ownerId;
  }

  async function ensureDatabase() {
    try {
      await connectDb();
      await Url.init();
    } catch (error) {
      error.isDatabaseError = true;
      throw error;
    }
  }

  function publicLink(document, baseUrl) {
    return {
      originalUrl: document.originalUrl,
      shortCode: document.shortCode,
      shortUrl: new URL(encodeURIComponent(document.shortCode), baseUrl).toString(),
      clicks: document.clicks,
      createdAt: document.createdAt,
      updatedAt: document.updatedAt,
      lastVisitedAt: document.lastVisitedAt || null
    };
  }

  app.get('/api/health', async (req, res) => {
    try {
      await ensureDatabase();
      res.status(200).json({ success: true, application: 'ready', database: 'ready' });
    } catch (error) {
      res.status(503).json({ success: false, application: 'ready', database: 'unavailable' });
    }
  });

  app.post('/api/shorten', creationLimiter, async (req, res, next) => {
    try {
      const ownerId = getOwnerId(req, res);
      if (!ownerId) return;

      const baseUrl = getBaseUrl();
      const urlResult = validateOriginalUrl(req.body && req.body.originalUrl, baseUrl);
      if (!urlResult.valid) {
        return res.status(400).json({ success: false, error: urlResult.message });
      }
      const codeResult = validateCustomCode(req.body && req.body.customCode);
      if (!codeResult.valid) {
        return res.status(400).json({ success: false, error: codeResult.message });
      }

      await ensureDatabase();
      if (codeResult.value) {
        const document = await Url.create({
          originalUrl: urlResult.value,
          shortCode: codeResult.value,
          ownerId
        });
        return res.status(201).json({
          success: true,
          ...publicLink(document, baseUrl)
        });
      }

      for (let attempt = 0; attempt < MAX_RANDOM_CODE_ATTEMPTS; attempt += 1) {
        try {
          const document = await Url.create({
            originalUrl: urlResult.value,
            shortCode: generateCode(),
            ownerId
          });
          return res.status(201).json({
            success: true,
            ...publicLink(document, baseUrl)
          });
        } catch (error) {
          if (error.code !== 11000) throw error;
          if (attempt === MAX_RANDOM_CODE_ATTEMPTS - 1) {
            return res.status(503).json({
              success: false,
              error: 'A unique short link could not be generated. Please try again.'
            });
          }
        }
      }
    } catch (error) {
      if (error.code === 11000) {
        return res.status(409).json({ success: false, error: 'That custom short code is already taken.' });
      }
      next(error);
    }
  });

  app.get('/api/links', async (req, res, next) => {
    try {
      const ownerId = getOwnerId(req, res);
      if (!ownerId) return;
      const baseUrl = getBaseUrl();
      await ensureDatabase();
      const documents = await Url.find({ ownerId })
        .select('-ownerId -__v')
        .sort({ createdAt: -1 })
        .lean();
      res.status(200).json({
        success: true,
        links: documents.map((document) => publicLink(document, baseUrl))
      });
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/stats', async (req, res, next) => {
    try {
      const ownerId = getOwnerId(req, res);
      if (!ownerId) return;
      await ensureDatabase();
      const [totals, mostVisited] = await Promise.all([
        Url.aggregate([
          { $match: { ownerId } },
          { $group: { _id: null, totalLinks: { $sum: 1 }, totalClicks: { $sum: '$clicks' } } }
        ]),
        Url.findOne({ ownerId }).sort({ clicks: -1, createdAt: -1 }).select('-ownerId -__v').lean()
      ]);
      const baseUrl = getBaseUrl();
      const aggregate = totals[0] || { totalLinks: 0, totalClicks: 0 };
      res.status(200).json({
        success: true,
        totalLinks: aggregate.totalLinks,
        totalClicks: aggregate.totalClicks,
        mostVisited: mostVisited ? publicLink(mostVisited, baseUrl) : null
      });
    } catch (error) {
      next(error);
    }
  });

  app.use(express.static(publicDir));

  async function redirectShortLink(req, res, next, countClick) {
    try {
      const { shortCode } = req.params;
      if (!/^[A-Za-z0-9_-]{3,30}$/.test(shortCode)) {
        return res.status(404).sendFile(path.join(publicDir, '404.html'));
      }
      await ensureDatabase();
      const document = countClick
        ? await Url.findOneAndUpdate(
          { shortCode },
          { $inc: { clicks: 1 }, $set: { lastVisitedAt: new Date() } },
          { new: true }
        ).select('originalUrl')
        : await Url.findOne({ shortCode }).select('originalUrl');

      if (!document) return res.status(404).sendFile(path.join(publicDir, '404.html'));
      res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.set('Pragma', 'no-cache');
      res.set('Expires', '0');
      return res.redirect(302, document.originalUrl);
    } catch (error) {
      next(error);
    }
  }

  app.head('/:shortCode', (req, res, next) => redirectShortLink(req, res, next, false));
  app.get('/:shortCode', (req, res, next) => redirectShortLink(req, res, next, true));

  app.use((req, res) => {
    if (req.path === '/api' || req.path.startsWith('/api/')) {
      return res.status(404).json({ success: false, error: 'API endpoint not found.' });
    }
    res.status(404).sendFile(path.join(publicDir, '404.html'));
  });

  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error.type === 'entity.too.large') {
      return res.status(413).json({ success: false, error: 'Request body is too large.' });
    }
    if (error.type === 'entity.parse.failed') {
      return res.status(400).json({ success: false, error: 'Request body must contain valid JSON.' });
    }
    if (error.isDatabaseError || error.name === 'MongooseServerSelectionError' ||
        error.name === 'MongoNetworkError' || error.name === 'MongoNotConnectedError') {
      return res.status(503).json({
        success: false,
        error: 'The database is temporarily unavailable. Please try again shortly.'
      });
    }
    const status = Number.isInteger(error.status) && error.status >= 400 && error.status < 600
      ? error.status : 500;
    if (req.path === '/api' || req.path.startsWith('/api/')) {
      return res.status(status).json({
        success: false,
        error: status === 500 ? 'An unexpected server error occurred.' : error.message
      });
    }
    return res.status(status).send('Shrinkr could not complete this request. Please try again later.');
  });

  return app;
}

module.exports = createApp();
module.exports.createApp = createApp;
