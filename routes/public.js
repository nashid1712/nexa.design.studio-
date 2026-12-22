const express = require('express');
const Design = require('../models/Design');
const {
  renderHome,
  renderAbout,
  renderServices,
  renderPortfolio,
  renderProject,
  renderContact,
  contactValidation,
  submitContact
} = require('../controllers/publicController');

const router = express.Router();

router.get('/robots.txt', (req, res) => {
  const siteUrl = (process.env.SITE_URL || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');
  res.type('text/plain').send(`User-agent: *\nAllow: /\nDisallow: /admin\nSitemap: ${siteUrl}/sitemap.xml\n`);
});

router.get('/sitemap.xml', async (req, res, next) => {
  try {
    const siteUrl = (process.env.SITE_URL || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');
    const staticPaths = ['/', '/about', '/services', '/portfolio', '/contact'];
    const projects = await Design.find({}, '_id updatedAt').sort({ updatedAt: -1 }).lean();
    const urls = staticPaths.map((pathname) => `<url><loc>${siteUrl}${pathname}</loc></url>`);
    for (const project of projects) {
      const lastmod = project.updatedAt ? `<lastmod>${new Date(project.updatedAt).toISOString()}</lastmod>` : '';
      urls.push(`<url><loc>${siteUrl}/work/${project._id}</loc>${lastmod}</url>`);
    }

    res.type('application/xml').send(
      `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.join('')}</urlset>`
    );
  } catch (error) {
    next(error);
  }
});

router.get('/', renderHome);
router.get('/about', renderAbout);
router.get('/services', renderServices);
router.get('/portfolio', renderPortfolio);
router.get('/work/:id', renderProject);
router.get('/contact', renderContact);
router.post('/contact', contactValidation, submitContact);

module.exports = router;
