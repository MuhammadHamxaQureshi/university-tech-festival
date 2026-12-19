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
  // Final task: program allocation, attendance, cancellation.
  venueCode: { type: String, default: '' },
  venueName: { type: String, default: '' },
  festivalDay: { type: Number, default: null }, // 1, 2 or 3
  dayDate: { type: String, default: '' },
  startMin: { type: Number, default: null }, // minutes after midnight PKT
  endMin: { type: Number, default: null },
  scheduleVersion: { type: Number, default: 0 },
  attendanceState: {
    type: String,
    enum: ['not-open', 'open', 'final'],
    default: 'not-open',
  },
  attendanceOpenedAt: { type: Date, default: null },
  attendanceFinalAt: { type: Date, default: null },
  cancelled: { type: Boolean, default: false },
  cancelledAt: { type: Date, default: null },
  cancellationReason: { type: String, default: '' },
  cancelledSession: { type: mongoose.Schema.Types.Mixed, default: null },
}, { timestamps: true });

module.exports = mongoose.model('Event', eventSchema);