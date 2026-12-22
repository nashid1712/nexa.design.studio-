const mongoose = require('mongoose');
const { body } = require('express-validator');
const Category = require('../models/Category');
const Contact = require('../models/Contact');
const Design = require('../models/Design');
const SiteSettings = require('../models/SiteSettings');
const { validateRequest } = require('../middleware/validation');

const services = [
  {
    index: '01',
    title: 'Brand Identity Design',
    description: 'Distinctive visual identities that make your brand instantly recognizable.',
    icon: 'bi-gem'
  },
  {
    index: '02',
    title: 'Graphic Design',
    description: 'Thoughtful print and digital design shaped around your message.',
    icon: 'bi-bezier2'
  },
  {
    index: '03',
    title: 'Social Media Design',
    description: 'Consistent, scroll-stopping creative built for social platforms.',
    icon: 'bi-chat-square-heart'
  },
  {
    index: '04',
    title: 'Website Design',
    description: 'Clear, considered digital experiences that put your story first.',
    icon: 'bi-window'
  },
  {
    index: '05',
    title: 'Digital Creative Solutions',
    description: 'Flexible creative assets for the ways your audience connects online.',
    icon: 'bi-lightning'
  },
  {
    index: '06',
    title: 'Marketing Design',
    description: 'Campaign visuals that bring your message together across channels.',
    icon: 'bi-megaphone'
  }
];

function normalizeLegacyBrandSettings(settings) {
  if (settings) {
    if (settings.instagram === 'nexa.design_studio') settings.instagram = '';
    if (settings.tagline === 'DREAM. DESIGN. INSPIRE.') settings.tagline = 'CREATE BEYOND LIMITS.';
  }
  return settings;
}

async function renderHome(req, res, next) {
  try {
    const [categories, storedSettings] = await Promise.all([
      Category.find().sort({ sortOrder: 1, name: 1 }).lean(),
      SiteSettings.findOne({ key: 'primary' }).lean()
    ]);
    const settings = normalizeLegacyBrandSettings(storedSettings);

    const selectedCategory = typeof req.query.category === 'string' ? req.query.category : '';
    const category = categories.find((item) => item.slug === selectedCategory);
    const designs = await Design.find(category ? { category: category._id } : {})
      .populate('category', 'name slug')
      .sort({ createdAt: -1 })
      .limit(3)
      .lean();

    res.render('home', {
      title: 'DEZELIO | Create Beyond Limits',
      description: 'DEZELIO is a global creative studio shaping thoughtful brand identities and digital experiences.',
      categories,
      designs,
      selectedCategory,
      settings,
      services
    });
  } catch (error) {
    next(error);
  }
}

async function renderServices(req, res, next) {
  try {
    res.render('services', {
      title: 'Services | DEZELIO — Global Creative Studio',
      description: 'Explore brand identity, graphic, social media, website, digital, and marketing design services from DEZELIO.',
      services
    });
  } catch (error) {
    next(error);
  }
}

async function renderPortfolio(req, res, next) {
  try {
    const categories = await Category.find().sort({ sortOrder: 1, name: 1 }).lean();
    const selectedCategory = typeof req.query.category === 'string' ? req.query.category : '';
    const category = categories.find((item) => item.slug === selectedCategory);
    const designs = await Design.find(category ? { category: category._id } : {})
      .populate('category', 'name slug')
      .sort({ createdAt: -1 })
      .lean();

    res.render('portfolio', {
      title: 'Portfolio | DEZELIO — Global Creative Studio',
      description: 'Explore selected creative work from DEZELIO, a global creative studio.',
      categories,
      designs,
      selectedCategory
    });
  } catch (error) {
    next(error);
  }
}

async function renderProject(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(404).render('404', { title: 'Project not found | DEZELIO' });
    }

    const design = await Design.findById(req.params.id).populate('category', 'name slug').lean();
    if (!design) return res.status(404).render('404', { title: 'Project not found | DEZELIO' });

    return res.render('project', {
      title: `${design.title} | DEZELIO Portfolio`,
      description: design.description || `${design.title} — a selected DEZELIO creative project.`,
      ogImage: design.imageUrl,
      design
    });
  } catch (error) {
    return next(error);
  }
}

async function renderAbout(req, res, next) {
  try {
    const settings = normalizeLegacyBrandSettings(await SiteSettings.findOne({ key: 'primary' }).lean());
    res.render('about', {
      title: 'About | DEZELIO — Global Creative Studio',
      description: 'Meet DEZELIO: an independent global creative studio building thoughtful brand and digital experiences.',
      settings
    });
  } catch (error) {
    next(error);
  }
}

async function renderContact(req, res, next) {
  try {
    const settings = normalizeLegacyBrandSettings(await SiteSettings.findOne({ key: 'primary' }).lean());
    res.render('contact', {
      title: 'Contact | DEZELIO — Global Creative Studio',
      description: 'Start a conversation with DEZELIO about your next creative project.',
      settings,
      services
    });
  } catch (error) {
    next(error);
  }
}

const contactValidation = [
  body('name').trim().isLength({ min: 2, max: 100 }).withMessage('Enter your name (2–100 characters).'),
  body('email').trim().isEmail().normalizeEmail().withMessage('Enter a valid email address.'),
  body('subject').trim().isLength({ min: 2, max: 150 }).withMessage('Subject must be 2–150 characters.'),
  body('service').isIn([...services.map((service) => service.title), 'Something else']).withMessage('Choose a service.'),
  body('message').trim().isLength({ min: 10, max: 3000 }).withMessage('Message must be 10–3000 characters.'),
  validateRequest
];

async function submitContact(req, res, next) {
  try {
    const { name, email, subject, service, message } = req.body;
    await Contact.create({ name, email, subject, service, message });
    req.session.flash = { type: 'success', message: 'Thanks for reaching out. Your enquiry has been sent.' };
    res.redirect('/contact');
  } catch (error) {
    next(error);
  }
}

module.exports = {
  renderHome,
  renderAbout,
  renderServices,
  renderPortfolio,
  renderProject,
  renderContact,
  contactValidation,
  submitContact
};
