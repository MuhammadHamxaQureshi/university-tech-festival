const mongoose = require('mongoose');

// All activity timestamps in these models use the stored festival clock,
// never real time. A global sequence number breaks same-minute ties.

const teamSchema = new mongoose.Schema({
  event: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', required: true },
  name: { type: String, required: true, trim: true },
  captain: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  members: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
  locked: { type: Boolean, default: false },
  status: { type: String, enum: ['active', 'dissolved'], default: 'active' },
  createdAt: { type: Date, required: true },
  seq: { type: Number, required: true },
});

const invitationSchema = new mongoose.Schema({
  event: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', required: true },
  eventCode: { type: String, required: true },
  team: { type: mongoose.Schema.Types.ObjectId, ref: 'Team', required: true },
  teamName: { type: String, required: true },
  sender: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  senderName: { type: String, default: '' },
  senderEmail: { type: String, default: '' },
  recipient: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  recipientName: { type: String, default: '' },
  recipientEmail: { type: String, default: '' },
  status: {
    type: String,
    enum: ['pending', 'accepted', 'declined', 'revoked', 'expired'],
    default: 'pending',
  },
  createdAt: { type: Date, required: true },
  seq: { type: Number, required: true },
  outcomeAt: { type: Date, default: null },
});

const rosterMemberSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  name: { type: String, default: '' },
  email: { type: String, default: '' },
  division: { type: String, default: '' },
}, { _id: false });

const entrySchema = new mongoose.Schema({
  event: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', required: true },
  eventCode: { type: String, required: true },
  eventTitle: { type: String, default: '' },
  kind: { type: String, enum: ['Workshop', 'Competition'], required: true },
  team: { type: mongoose.Schema.Types.ObjectId, ref: 'Team', default: null },
  teamName: { type: String, default: '' },
  roster: [rosterMemberSchema],
  memberIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
  captain: { type: rosterMemberSchema, required: true },
  division: { type: String, enum: ['A', 'B', 'C'], required: true },
  status: {
    type: String,
    enum: ['confirmed', 'waiting', 'withdrawn', 'expired', 'declined'],
    required: true,
  },
  submittedAt: { type: Date, required: true },
  seq: { type: Number, required: true },
  confirmedAt: { type: Date, default: null },
  withdrawnAt: { type: Date, default: null },
  withdrawalReason: { type: String, default: '' },
  withdrawnBy: {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    name: { type: String, default: '' },
    role: { type: String, default: '' },
  },
  expiredAt: { type: Date, default: null },
  // Final task: one invoice per confirmed entry.
  invoice: {
    originalFee: { type: Number, default: null },
    discount: { type: Number, default: null },
    charge: { type: Number, default: null },
    verifiedAmount: { type: Number, default: 0 },
    balanceVoided: { type: Boolean, default: false },
    refundEntitlement: { type: Number, default: 0 },
    refundedAmount: { type: Number, default: 0 },
    refundKind: { type: String, default: '' },
  },
});

const noticeSchema = new mongoose.Schema({
  recipient: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  event: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', default: null },
  eventCode: { type: String, default: '' },
  action: { type: String, required: true },
  message: { type: String, required: true },
  entry: { type: mongoose.Schema.Types.ObjectId, ref: 'Entry', default: null },
  team: { type: mongoose.Schema.Types.ObjectId, ref: 'Team', default: null },
  teamName: { type: String, default: '' },
  createdAt: { type: Date, required: true },
  seq: { type: Number, required: true },
  read: { type: Boolean, default: false },
});

const counterSchema = new mongoose.Schema({
  _id: { type: String, required: true },
  seq: { type: Number, default: 0 },
});

module.exports = {
  Team: mongoose.model('Team', teamSchema),
  Invitation: mongoose.model('Invitation', invitationSchema),
  Entry: mongoose.model('Entry', entrySchema),
  Notice: mongoose.model('Notice', noticeSchema),
  Counter: mongoose.model('Counter', counterSchema),
};
