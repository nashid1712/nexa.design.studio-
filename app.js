const path = require('path');
const fs = require('fs');
const express = require('express');
const Handlebars = require('handlebars');
const helmet = require('helmet');
const session = require('express-session');
const { MongoStore } = require('connect-mongo');
const multer = require('multer');
const mongoose = require('mongoose');
const { csrfSync } = require('csrf-sync');
const publicRoutes = require('./routes/public');
const adminRoutes = require('./routes/admin');
const SiteSettings = require('./models/SiteSettings');

const app = express();
const isProduction = process.env.NODE_ENV === 'production';
app.disable('x-powered-by');
const contentSecurityPolicy = {
  defaultSrc: ["'self'"],
  styleSrc: ["'self'", "'unsafe-inline'", 'https://cdn.jsdelivr.net', 'https://fonts.googleapis.com'],
  scriptSrc: ["'self'", 'https://cdn.jsdelivr.net'],
  fontSrc: ["'self'", 'https://fonts.gstatic.com', 'https://cdn.jsdelivr.net'],
  imgSrc: ["'self'", 'data:', 'blob:', 'https://res.cloudinary.com'],
  connectSrc: ["'self'"],
  objectSrc: ["'none'"]
};
if (isProduction) contentSecurityPolicy.upgradeInsecureRequests = [];

const partialsDirectory = path.join(__dirname, 'views', 'partials');
for (const filename of fs.readdirSync(partialsDirectory)) {
  if (filename.endsWith('.hbs')) {
    const partialName = path.basename(filename, '.hbs');
    Handlebars.registerPartial(partialName, fs.readFileSync(path.join(partialsDirectory, filename), 'utf8'));
  }
}
Handlebars.registerHelper('eq', (left, right) => String(left) === String(right));
Handlebars.registerHelper('formatDate', (value) => new Date(value).toLocaleDateString('en', {
      year: 'numeric',
      month: 'short',
      day: 'numeric'
}));
app.engine('hbs', (filePath, options, callback) => {
  fs.readFile(filePath, 'utf8', (readError, source) => {
    if (readError) return callback(readError);
    try {
      return callback(null, Handlebars.compile(source)(options));
    } catch (renderError) {
      return callback(renderError);
    }
  });
});
app.set('view engine', 'hbs');
app.set('views', path.join(__dirname, 'views'));

app.use(helmet({ contentSecurityPolicy: { directives: contentSecurityPolicy } }));
if (isProduction) app.set('trust proxy', 1);
app.use(express.urlencoded({ extended: false, limit: '20kb' }));
app.use(express.json({ limit: '20kb' }));
app.get('/health', (req, res) => {
  const isReady = mongoose.connection.readyState === 1;
  res.status(isReady ? 200 : 503).json({ status: isReady ? 'ok' : 'unavailable' });
});
app.use(express.static(path.join(__dirname, 'public'), {
  maxAge: isProduction ? '1d' : 0,
  etag: true
}));

if (!process.env.SESSION_SECRET) {
  throw new Error('SESSION_SECRET is required.');
}
if (process.env.SESSION_SECRET.length < 32) {
  throw new Error('SESSION_SECRET must contain at least 32 characters.');
}

const sessionStore = process.env.NODE_ENV === 'test'
  ? undefined
  : MongoStore.create({
    mongoUrl: process.env.MONGODB_URI,
    collectionName: 'sessions',
    ttl: 60 * 60 * 24 * 7
  });

app.use(session({
  name: 'nexa.sid',
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  store: sessionStore,
  cookie: {
    httpOnly: true,
    secure: isProduction,
    sameSite: 'lax',
    maxAge: 1000 * 60 * 60 * 24 * 7
  }
}));

const { csrfSynchronisedProtection, generateToken } = csrfSync({
  getTokenFromRequest: (req) => req.body && req.body._csrf
});
const protectCsrf = (req, res, next) => {
  if (req.is('multipart/form-data')) return next();
  return csrfSynchronisedProtection(req, res, next);
};
app.locals.csrfProtection = csrfSynchronisedProtection;
app.use(protectCsrf);
app.use(async (req, res, next) => {
  try {
    res.locals.csrfToken = generateToken(req);
    res.locals.currentAdmin = req.session.adminName || null;
    res.locals.flash = req.session.flash || null;
    delete req.session.flash;
    res.locals.year = new Date().getFullYear();
    res.locals.siteUrl = (process.env.SITE_URL || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');
    res.locals.canonicalUrl = `${res.locals.siteUrl}${req.path}`;
    res.locals.noIndex = req.path.startsWith('/admin');
    res.locals.siteSettings = await SiteSettings.findOne({ key: 'primary' }).lean();
    if (res.locals.siteSettings && res.locals.siteSettings.instagram === 'nexa.design_studio') {
      res.locals.siteSettings.instagram = '';
    }
    next();
  } catch (error) {
    next(error);
  }
});

app.use('/', publicRoutes);
app.use('/admin', adminRoutes);
app.use((req, res) => res.status(404).render('404', { title: 'Page not found | DEZELIO' }));

app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  const status = error.status
    || (error instanceof multer.MulterError ? (error.code === 'LIMIT_FILE_SIZE' ? 413 : 400) : null)
    || (['ValidationError', 'CastError'].includes(error.name) ? 400 : 500);
  if (status >= 500) console.error(error);
  const message = status >= 500 && !error.expose
    ? 'Something went wrong on our end. Please try again shortly.'
    : error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE'
      ? 'Image uploads must be 10 MB or smaller.'
      : error.message;
  if (req.xhr || req.is('application/json')) {
    return res.status(status).json({ error: message });
  }
  res.status(status).render('error', { title: 'Something went wrong | DEZELIO', errorMessage: message });
});

module.exports = app;
