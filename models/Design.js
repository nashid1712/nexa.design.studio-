const mongoose = require('mongoose');

const designSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true, maxlength: 120 },
  description: { type: String, trim: true, maxlength: 1000, default: '' },
  category: { type: mongoose.Schema.Types.ObjectId, ref: 'Category', required: true },
  imageUrl: { type: String, required: true },
  cloudinaryPublicId: { type: String, required: true },
  projectType: {
    type: String,
    enum: ['unclassified', 'concept', 'client'],
    default: 'unclassified'
  }
}, { timestamps: true });

designSchema.index({ title: 'text', description: 'text' });

module.exports = mongoose.model('Design', designSchema);
