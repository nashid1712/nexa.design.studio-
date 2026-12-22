const mongoose = require('mongoose');

const settingsSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true, default: 'primary' },
  email: { type: String, trim: true, lowercase: true, maxlength: 254, default: '' },
  location: { type: String, trim: true, maxlength: 120, default: '' },
  instagram: { type: String, trim: true, maxlength: 80, default: '' },
  behanceUrl: { type: String, trim: true, maxlength: 500, default: '' },
  linkedinUrl: { type: String, trim: true, maxlength: 500, default: '' },
  tagline: { type: String, trim: true, maxlength: 120, default: 'CREATE BEYOND LIMITS.' }
}, { timestamps: true });

module.exports = mongoose.model('SiteSettings', settingsSchema);
