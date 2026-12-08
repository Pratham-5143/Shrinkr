const mongoose = require('mongoose');

const urlSchema = new mongoose.Schema({
  originalUrl: {
    type: String,
    required: true,
    maxlength: 2048
  },
  shortCode: {
    type: String,
    required: true,
    minlength: 3,
    maxlength: 30,
    unique: true
  },
  clicks: {
    type: Number,
    default: 0,
    min: 0
  },
  ownerId: {
    type: String,
    required: true,
    select: false,
    index: true
  },
  lastVisitedAt: {
    type: Date,
    default: null
  }
}, { timestamps: true });

module.exports = mongoose.models.Url || mongoose.model('Url', urlSchema);
