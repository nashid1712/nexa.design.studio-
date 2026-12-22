const bcrypt = require('bcryptjs');
const { body } = require('express-validator');
const Admin = require('../models/Admin');
const Category = require('../models/Category');
const Contact = require('../models/Contact');
const Design = require('../models/Design');
const SiteSettings = require('../models/SiteSettings');
const { deleteImage, isConfigured, uploadImage } = require('../config/cloudinary');
const { validateRequest } = require('../middleware/validation');
const slugify = require('../utils/slugify');
const detectImageMime = require('../utils/image-signature');
const DUMMY_PASSWORD_HASH = bcrypt.hashSync('dezelio-no-user-placeholder', 12);

function includeProjectTypes(projects) {
  return projects.map((project) => ({
    ...project,
    projectType: project.projectType || 'unclassified'
  }));
}

async function renderLogin(req, res) {
  if (req.session.adminId) return res.redirect('/admin');
  return res.render('admin/login', { title: 'Admin sign in | DEZELIO' });
}

async function login(req, res, next) {
  try {
    const identity = String(req.body.identity || '').trim();
    const password = String(req.body.password || '');
    const admin = await Admin.findOne({
      $or: [{ username: identity }, { email: identity.toLowerCase() }]
    }).select('+passwordHash');
    const validPassword = admin
      ? await bcrypt.compare(password, admin.passwordHash)
      : await bcrypt.compare(password, DUMMY_PASSWORD_HASH);

    if (!admin || !validPassword) {
      req.session.flash = { type: 'error', message: 'The username or password was not recognized.' };
      return res.redirect('/admin/login');
    }

    await new Promise((resolve, reject) => {
      req.session.regenerate((error) => error ? reject(error) : resolve());
    });
    req.session.adminId = admin._id.toString();
    req.session.adminName = admin.username;
    await new Promise((resolve, reject) => {
      req.session.save((error) => error ? reject(error) : resolve());
    });
    return res.redirect('/admin');
  } catch (error) {
    return next(error);
  }
}

async function logout(req, res, next) {
  req.session.destroy((error) => {
    if (error) return next(error);
    res.clearCookie('nexa.sid');
    return res.redirect('/admin/login');
  });
}

async function dashboard(req, res, next) {
  try {
    const [designCount, categoryCount, newMessages, recentDesigns, recentMessages] = await Promise.all([
      Design.countDocuments(),
      Category.countDocuments(),
      Contact.countDocuments({ status: 'new' }),
      Design.find().populate('category', 'name').sort({ createdAt: -1 }).limit(5).lean(),
      Contact.find().sort({ createdAt: -1 }).limit(5).lean()
    ]);
    res.render('admin/dashboard', {
      title: 'Dashboard | DEZELIO',
      stats: { designCount, categoryCount, newMessages },
      recentDesigns: includeProjectTypes(recentDesigns),
      recentMessages
    });
  } catch (error) {
    next(error);
  }
}

async function listDesigns(req, res, next) {
  try {
    const query = {};
    const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 100) : '';
    const categoryId = typeof req.query.category === 'string' ? req.query.category : '';
    if (search) {
      const escapedSearch = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      query.$or = [
        { title: { $regex: escapedSearch, $options: 'i' } },
        { description: { $regex: escapedSearch, $options: 'i' } }
      ];
    }
    if (categoryId) query.category = categoryId;
    const [designs, categories] = await Promise.all([
      Design.find(query).populate('category', 'name').sort({ createdAt: -1 }).lean(),
      Category.find().sort({ sortOrder: 1, name: 1 }).lean()
    ]);
    res.render('admin/designs', {
      title: 'Manage projects | DEZELIO',
      designs: includeProjectTypes(designs),
      categories,
      search,
      selectedCategory: categoryId
    });
  } catch (error) {
    next(error);
  }
}

async function renderNewDesign(req, res, next) {
  try {
    const categories = await Category.find().sort({ sortOrder: 1, name: 1 }).lean();
    res.render('admin/design-form', {
      title: 'Add a project | DEZELIO',
      categories,
      isNew: true,
      cloudinaryConfigured: isConfigured
    });
  } catch (error) {
    next(error);
  }
}

async function renderEditDesign(req, res, next) {
  try {
    const [design, categories] = await Promise.all([
      Design.findById(req.params.id).lean(),
      Category.find().sort({ sortOrder: 1, name: 1 }).lean()
    ]);
    if (!design) return res.status(404).render('404', { title: 'Not found' });
    return res.render('admin/design-form', {
      title: 'Edit project | DEZELIO',
      design,
      categories,
      isNew: false,
      cloudinaryConfigured: isConfigured
    });
  } catch (error) {
    return next(error);
  }
}

const designFields = [
  body('title').trim().isLength({ min: 2, max: 120 }).withMessage('Title must be 2–120 characters.'),
  body('description').trim().isLength({ max: 1000 }).withMessage('Description must be at most 1000 characters.'),
  body('category').isMongoId().withMessage('Choose a valid category.'),
  body('projectType').isIn(['unclassified', 'concept', 'client']).withMessage('Choose a project type.'),
  validateRequest
];

function completeDesignSave(req, res, next, message) {
  req.session.flash = { type: 'success', message };
  if (!(req.xhr || req.is('application/json'))) {
    return res.redirect('/admin/designs');
  }
  return req.session.save((error) => {
    if (error) return next(error);
    return res.status(201).json({ message, redirect: '/admin/designs' });
  });
}

async function verifiedImage(file) {
  if (!file) return null;
  const acceptedTypes = ['image/jpeg', 'image/png', 'image/webp'];
  const detectedMime = detectImageMime(file.buffer);
  if (!acceptedTypes.includes(detectedMime) || detectedMime !== file.mimetype) {
    const error = new Error('The image content must be a valid JPG, PNG, or WebP file.');
    error.status = 400;
    throw error;
  }
  return file.buffer;
}

async function createDesign(req, res, next) {
  let uploaded;
  try {
    const buffer = await verifiedImage(req.file);
    if (!buffer) {
      if (req.xhr || req.is('application/json')) {
        return res.status(422).json({ error: 'Choose an image to upload.' });
      }
      req.session.flash = { type: 'error', message: 'Choose an image to upload.' };
      return res.redirect('/admin/designs/new');
    }
    const categoryExists = await Category.exists({ _id: req.body.category });
    if (!categoryExists) {
      if (req.xhr || req.is('application/json')) {
        return res.status(422).json({ error: 'Choose an available category.' });
      }
      req.session.flash = { type: 'error', message: 'Choose an available category.' };
      return res.redirect('/admin/designs/new');
    }

    uploaded = await uploadImage(buffer);
    await Design.create({
      title: req.body.title,
      description: req.body.description,
      category: req.body.category,
      projectType: req.body.projectType,
      imageUrl: uploaded.secure_url,
      cloudinaryPublicId: uploaded.public_id
    });
    return completeDesignSave(req, res, next, 'Design added to your portfolio.');
  } catch (error) {
    if (uploaded) {
      try {
        await deleteImage(uploaded.public_id);
      } catch (cleanupError) {
        console.error('Could not clean up an unlinked Cloudinary upload:', cleanupError.message);
      }
    }
    return next(error);
  }
}

async function updateDesign(req, res, next) {
  let uploaded;
  try {
    const design = await Design.findById(req.params.id);
    if (!design) return res.status(404).render('404', { title: 'Not found' });
    const categoryExists = await Category.exists({ _id: req.body.category });
    if (!categoryExists) {
      if (req.xhr || req.is('application/json')) {
        return res.status(422).json({ error: 'Choose an available category.' });
      }
      req.session.flash = { type: 'error', message: 'Choose an available category.' };
      return res.redirect(`/admin/designs/${design.id}/edit`);
    }

    const buffer = await verifiedImage(req.file);
    if (buffer) uploaded = await uploadImage(buffer);
    const previousPublicId = design.cloudinaryPublicId;

    design.title = req.body.title;
    design.description = req.body.description;
    design.category = req.body.category;
    design.projectType = req.body.projectType;
    if (uploaded) {
      design.imageUrl = uploaded.secure_url;
      design.cloudinaryPublicId = uploaded.public_id;
    }
    await design.save();

    if (uploaded) {
      try {
        await deleteImage(previousPublicId);
      } catch (cleanupError) {
        console.error('Could not remove the replaced Cloudinary image:', cleanupError.message);
        req.session.flash = {
          type: 'success',
          message: 'Design updated; the old image could not be removed from Cloudinary.'
        };
        return res.redirect('/admin/designs');
      }
    }
    return completeDesignSave(req, res, next, 'Design updated.');
  } catch (error) {
    if (uploaded) {
      try {
        await deleteImage(uploaded.public_id);
      } catch (cleanupError) {
        console.error('Could not clean up an unlinked Cloudinary upload:', cleanupError.message);
      }
    }
    return next(error);
  }
}

async function removeDesign(req, res, next) {
  try {
    const design = await Design.findByIdAndDelete(req.params.id);
    if (!design) {
      req.session.flash = { type: 'error', message: 'That design was already removed.' };
      return res.redirect('/admin/designs');
    }
    try {
      await deleteImage(design.cloudinaryPublicId);
      req.session.flash = { type: 'success', message: 'Design deleted.' };
    } catch (cleanupError) {
      console.error('Could not remove the deleted design image from Cloudinary:', cleanupError.message);
      req.session.flash = {
        type: 'success',
        message: 'Design deleted from the portfolio, but its Cloudinary image could not be removed.'
      };
    }
    return res.redirect('/admin/designs');
  } catch (error) {
    return next(error);
  }
}

async function listCategories(req, res, next) {
  try {
    const categories = await Category.find().sort({ sortOrder: 1, name: 1 }).lean();
    res.render('admin/categories', { title: 'Manage categories | DEZELIO', categories });
  } catch (error) {
    next(error);
  }
}

const categoryValidation = [
  body('name').trim().isLength({ min: 2, max: 60 }).withMessage('Category must be 2–60 characters.'),
  validateRequest
];

async function createCategory(req, res, next) {
  try {
    const name = req.body.name.trim();
    const slug = slugify(name);
    if (!slug) {
      req.session.flash = { type: 'error', message: 'Enter a category name containing letters or numbers.' };
      return res.redirect('/admin/categories');
    }
    await Category.create({ name, slug });
    req.session.flash = { type: 'success', message: 'Category created.' };
    return res.redirect('/admin/categories');
  } catch (error) {
    if (error.code === 11000) {
      req.session.flash = { type: 'error', message: 'A category with that name already exists.' };
      return res.redirect('/admin/categories');
    }
    return next(error);
  }
}

async function removeCategory(req, res, next) {
  try {
    const used = await Design.exists({ category: req.params.id });
    if (used) {
      req.session.flash = { type: 'error', message: 'Move or delete designs in this category before removing it.' };
      return res.redirect('/admin/categories');
    }
    const category = await Category.findByIdAndDelete(req.params.id);
    req.session.flash = {
      type: category ? 'success' : 'error',
      message: category ? 'Category deleted.' : 'Category was not found.'
    };
    return res.redirect('/admin/categories');
  } catch (error) {
    return next(error);
  }
}

async function listContacts(req, res, next) {
  try {
    const filter = ['new', 'read', 'archived'].includes(req.query.status)
      ? { status: req.query.status }
      : {};
    const contacts = await Contact.find(filter).sort({ createdAt: -1 }).lean();
    res.render('admin/contacts', { title: 'Contact messages | DEZELIO', contacts, selectedStatus: req.query.status || '' });
  } catch (error) {
    next(error);
  }
}

async function updateContactStatus(req, res, next) {
  try {
    const status = ['new', 'read', 'archived'].includes(req.body.status) ? req.body.status : null;
    if (!status) {
      req.session.flash = { type: 'error', message: 'Choose a valid message status.' };
      return res.redirect('/admin/contacts');
    }
    const contact = await Contact.findByIdAndUpdate(req.params.id, { status });
    req.session.flash = {
      type: contact ? 'success' : 'error',
      message: contact ? 'Message status updated.' : 'Message was not found.'
    };
    return res.redirect('/admin/contacts');
  } catch (error) {
    return next(error);
  }
}

async function deleteContact(req, res, next) {
  try {
    await Contact.findByIdAndDelete(req.params.id);
    req.session.flash = { type: 'success', message: 'Message deleted.' };
    return res.redirect('/admin/contacts');
  } catch (error) {
    return next(error);
  }
}

async function renderSettings(req, res, next) {
  try {
    const [settings, adminAccount] = await Promise.all([
      SiteSettings.findOne({ key: 'primary' }).lean(),
      Admin.findById(req.session.adminId).select('username email createdAt').lean()
    ]);
    if (settings) {
      if (settings.tagline === 'DREAM. DESIGN. INSPIRE.') settings.tagline = 'CREATE BEYOND LIMITS.';
      if (settings.instagram === 'nexa.design_studio') settings.instagram = '';
    }
    res.render('admin/settings', { title: 'Studio settings | DEZELIO', settings, adminAccount });
  } catch (error) {
    next(error);
  }
}

const settingsValidation = [
  body('email').optional({ checkFalsy: true }).trim().isEmail().withMessage('Enter a valid contact email.'),
  body('location').trim().isLength({ max: 120 }).withMessage('Location must be at most 120 characters.'),
  body('instagram').optional({ checkFalsy: true }).trim().matches(/^@?[A-Za-z0-9._]{1,30}$/).withMessage('Use a valid Instagram username.'),
  body('behanceUrl').optional({ checkFalsy: true }).trim().isURL({ require_protocol: true, protocols: ['https'] }).withMessage('Enter a valid HTTPS Behance URL.'),
  body('linkedinUrl').optional({ checkFalsy: true }).trim().isURL({ require_protocol: true, protocols: ['https'] }).withMessage('Enter a valid HTTPS LinkedIn URL.'),
  body('tagline').trim().isLength({ min: 2, max: 120 }).withMessage('Tagline must be 2–120 characters.'),
  validateRequest
];

async function saveSettings(req, res, next) {
  try {
    await SiteSettings.findOneAndUpdate(
      { key: 'primary' },
      {
        $set: {
          email: req.body.email,
          location: req.body.location,
          instagram: (req.body.instagram || '').replace(/^@/, ''),
          behanceUrl: req.body.behanceUrl || '',
          linkedinUrl: req.body.linkedinUrl || '',
          tagline: req.body.tagline
        },
        $setOnInsert: { key: 'primary' }
      },
      { upsert: true, runValidators: true }
    );
    req.session.flash = { type: 'success', message: 'Studio settings saved.' };
    return res.redirect('/admin/settings');
  } catch (error) {
    return next(error);
  }
}

const usernameChangeValidation = [
  body('currentUsername')
    .trim()
    .isLength({ min: 1, max: 254 })
    .withMessage('Enter your current username.'),
  body('newUsername')
    .trim()
    .isLength({ min: 3, max: 30 })
    .withMessage('Your new username must be 3–30 characters.')
    .bail()
    .matches(/^[A-Za-z0-9._-]+$/)
    .withMessage('Use only letters, numbers, periods, underscores, and hyphens in your username.')
    .bail()
    .custom((value, { req }) => value !== String(req.body.currentUsername || '').trim())
    .withMessage('Choose a username different from your current username.'),
  body('confirmNewUsername')
    .custom((value, { req }) =>
      typeof value === 'string' && value.trim() === String(req.body.newUsername || '').trim())
    .withMessage('New username and confirmation do not match.'),
  validateRequest
];

async function changeAdminUsername(req, res, next) {
  try {
    const admin = await Admin.findById(req.session.adminId);
    if (!admin) {
      req.session.flash = { type: 'error', message: 'Your admin account could not be found. Please sign in again.' };
      return req.session.destroy((error) => {
        if (error) return next(error);
        res.clearCookie('nexa.sid');
        return res.redirect('/admin/login');
      });
    }

    const currentUsername = req.body.currentUsername.trim();
    const newUsername = req.body.newUsername.trim();
    if (admin.username !== currentUsername) {
      req.session.flash = { type: 'error', message: 'The current username does not match your admin account.' };
      return res.redirect('/admin/settings');
    }

    const usernameInUse = await Admin.exists({ username: newUsername, _id: { $ne: admin._id } });
    if (usernameInUse) {
      req.session.flash = { type: 'error', message: 'That username is already in use. Choose another one.' };
      return res.redirect('/admin/settings');
    }

    const update = await Admin.updateOne(
      { _id: admin._id, username: currentUsername },
      { $set: { username: newUsername } },
      { runValidators: true }
    );
    if (update.modifiedCount !== 1) {
      req.session.flash = {
        type: 'error',
        message: 'Your username changed in another session. Refresh the settings and retry.'
      };
      return res.redirect('/admin/settings');
    }

    req.session.adminName = newUsername;
    req.session.flash = { type: 'success', message: 'Admin username changed successfully.' };
    return res.redirect('/admin/settings');
  } catch (error) {
    if (error.code === 11000) {
      req.session.flash = { type: 'error', message: 'That username is already in use. Choose another one.' };
      return res.redirect('/admin/settings');
    }
    return next(error);
  }
}

const passwordChangeValidation = [
  body('currentPassword')
    .isLength({ min: 1, max: 200 })
    .withMessage('Enter your current password.'),
  body('newPassword')
    .isLength({ min: 8, max: 72 })
    .withMessage('Your new password must be at least 8 characters and no more than 72 characters.')
    .bail()
    .custom((value) => Buffer.byteLength(value, 'utf8') <= 72)
    .withMessage('Your new password must be no more than 72 bytes.'),
  body('confirmNewPassword')
    .custom((value, { req }) => value === req.body.newPassword)
    .withMessage('New password and confirmation do not match.'),
  validateRequest
];

async function changeAdminPassword(req, res, next) {
  try {
    const admin = await Admin.findById(req.session.adminId).select('+passwordHash');
    if (!admin) {
      req.session.flash = { type: 'error', message: 'Your admin account could not be found. Please sign in again.' };
      return req.session.destroy((error) => {
        if (error) return next(error);
        res.clearCookie('nexa.sid');
        return res.redirect('/admin/login');
      });
    }

    const currentPasswordMatches = await bcrypt.compare(req.body.currentPassword, admin.passwordHash);
    if (!currentPasswordMatches) {
      req.session.flash = { type: 'error', message: 'The current password is incorrect.' };
      return res.redirect('/admin/settings');
    }

    const samePassword = await bcrypt.compare(req.body.newPassword, admin.passwordHash);
    if (samePassword) {
      req.session.flash = { type: 'error', message: 'Choose a new password that is different from your current password.' };
      return res.redirect('/admin/settings');
    }

    const passwordHash = await bcrypt.hash(req.body.newPassword, 12);
    const update = await Admin.updateOne(
      { _id: admin._id, passwordHash: admin.passwordHash },
      { $set: { passwordHash } },
      { runValidators: true }
    );

    if (update.modifiedCount !== 1) {
      req.session.flash = {
        type: 'error',
        message: 'Your password changed in another session. Sign in again and retry.'
      };
      return res.redirect('/admin/settings');
    }

    req.session.flash = { type: 'success', message: 'Admin password changed successfully.' };
    return res.redirect('/admin/settings');
  } catch (error) {
    return next(error);
  }
}

module.exports = {
  renderLogin,
  login,
  logout,
  dashboard,
  listDesigns,
  renderNewDesign,
  renderEditDesign,
  designFields,
  createDesign,
  updateDesign,
  removeDesign,
  listCategories,
  categoryValidation,
  createCategory,
  removeCategory,
  listContacts,
  updateContactStatus,
  deleteContact,
  renderSettings,
  settingsValidation,
  saveSettings,
  usernameChangeValidation,
  changeAdminUsername,
  passwordChangeValidation,
  changeAdminPassword
};
