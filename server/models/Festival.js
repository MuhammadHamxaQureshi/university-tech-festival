const mongoose = require('mongoose');

const festivalSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true, default: 'main' },
  title: { type: String, required: true, trim: true },
  firstDate: { type: String, required: true },
  clock: { type: Date, required: true },
  datesLocked: { type: Boolean, default: false },
}, { timestamps: true });

module.exports = mongoose.model('Festival', festivalSchema);