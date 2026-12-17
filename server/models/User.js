const mongoose = require('mongoose');

const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  email: {
    type: String,
    required: true,
    unique: true,
    trim: true,
    lowercase: true,
  },
  passwordHash: { type: String, required: true },
  role: {
    type: String,
    required: true,
    enum: ['participant', 'organizer', 'admin', 'judge'],
  },
  university: { type: String, trim: true, default: '' },
  division: { type: String, enum: ['A', 'B', 'C', ''], default: '' },
}, { timestamps: true });

module.exports = mongoose.model('User', userSchema);