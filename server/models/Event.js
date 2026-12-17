const mongoose = require('mongoose');

const eventSchema = new mongoose.Schema({
  code: {
    type: String,
    required: true,
    unique: true,
    trim: true,
    match: /^[A-Z0-9]+$/,
  },
  title: { type: String, required: true, trim: true },
  description: { type: String, required: true, trim: true },
  format: { type: String, required: true, enum: ['Workshop', 'Competition'] },
  capacity: { type: Number, required: true, min: 1, max: 28 },
  fee: { type: Number, required: true, min: 0, max: 5500 },
  opensAt: { type: Date, required: true },
  closesAt: { type: Date, required: true },
  owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  published: { type: Boolean, default: false },
}, { timestamps: true });

module.exports = mongoose.model('Event', eventSchema);