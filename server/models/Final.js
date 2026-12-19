const mongoose = require('mongoose');

// Final task models. All activity timestamps use the festival clock.

const venueSchema = new mongoose.Schema({
  code: { type: String, required: true, unique: true, trim: true, uppercase: true },
  name: { type: String, required: true, trim: true },
  seats: { type: Number, required: true, min: 1 },
});

const paymentSchema = new mongoose.Schema({
  entry: { type: mongoose.Schema.Types.ObjectId, ref: 'Entry', required: true },
  event: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', required: true },
  eventCode: { type: String, required: true },
  reference: { type: String, required: true, trim: true },
  referenceKey: { type: String, required: true, unique: true },
  amount: { type: Number, required: true },
  status: {
    type: String,
    enum: ['pending', 'verified', 'rejected', 'void'],
    default: 'pending',
  },
  submittedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  submittedAt: { type: Date, required: true },
  seq: { type: Number, required: true },
  decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  decidedAt: { type: Date, default: null },
  rejectionReason: { type: String, default: '' },
  verifiedBeforeCancellation: { type: Boolean, default: false },
  pendingAtCancellation: { type: Boolean, default: false },
});

const refundSchema = new mongoose.Schema({
  entry: { type: mongoose.Schema.Types.ObjectId, ref: 'Entry', required: true },
  event: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', required: true },
  eventCode: { type: String, required: true },
  transactionId: { type: String, required: true, trim: true },
  transactionKey: { type: String, required: true, unique: true },
  amount: { type: Number, required: true },
  paidBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  paidAt: { type: Date, required: true },
  seq: { type: Number, required: true },
});

const attendanceSchema = new mongoose.Schema({
  event: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', required: true },
  eventCode: { type: String, required: true },
  entry: { type: mongoose.Schema.Types.ObjectId, ref: 'Entry', required: true },
  teamName: { type: String, default: '' },
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  name: { type: String, default: '' },
  email: { type: String, default: '' },
  isCaptain: { type: Boolean, default: false },
  decision: { type: String, enum: ['pending', 'present', 'absent'], default: 'pending' },
  decidedAt: { type: Date, default: null },
});

const judgeAssignmentSchema = new mongoose.Schema({
  event: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', required: true },
  eventCode: { type: String, required: true },
  judge: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  judgeName: { type: String, default: '' },
  judgeEmail: { type: String, default: '' },
  active: { type: Boolean, default: true },
  assignedAt: { type: Date, required: true },
  seq: { type: Number, required: true },
});

const evaluationSchema = new mongoose.Schema({
  event: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', required: true },
  eventCode: { type: String, required: true },
  entry: { type: mongoose.Schema.Types.ObjectId, ref: 'Entry', required: true },
  teamName: { type: String, default: '' },
  judge: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  judgeName: { type: String, default: '' },
  kind: { type: String, enum: ['draft', 'submitted'], required: true },
  design: { type: Number, default: null },
  execution: { type: Number, default: null },
  impact: { type: Number, default: null },
  version: { type: Number, default: 0 },
  savedAt: { type: Date, required: true },
  seq: { type: Number, required: true },
});

const rankingRowSchema = new mongoose.Schema({
  entry: { type: mongoose.Schema.Types.ObjectId, ref: 'Entry', required: true },
  teamName: { type: String, default: '' },
  captainId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  memberIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
  rank: { type: Number, required: true },
  total: { type: Number, required: true },
  displayedTotal: { type: Number, required: true },
  averages: {
    design: { type: Number, required: true },
    execution: { type: Number, required: true },
    impact: { type: Number, required: true },
  },
  displayedAverages: {
    design: { type: Number, required: true },
    execution: { type: Number, required: true },
    impact: { type: Number, required: true },
  },
}, { _id: false });

const publicationSchema = new mongoose.Schema({
  event: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', required: true },
  eventCode: { type: String, required: true },
  version: { type: Number, required: true },
  ranking: [rankingRowSchema],
  overrides: [{
    entry: { type: mongoose.Schema.Types.ObjectId, ref: 'Entry' },
    criterion: { type: String, enum: ['design', 'execution', 'impact'] },
    certifiedScore: { type: Number },
    appeal: { type: mongoose.Schema.Types.ObjectId, ref: 'Appeal' },
    _id: false,
  }],
  publishedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  publishedAt: { type: Date, required: true },
  seq: { type: Number, required: true },
});

const appealSchema = new mongoose.Schema({
  event: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', required: true },
  eventCode: { type: String, required: true },
  entry: { type: mongoose.Schema.Types.ObjectId, ref: 'Entry', required: true },
  teamName: { type: String, default: '' },
  captain: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  criterion: { type: String, enum: ['design', 'execution', 'impact'], required: true },
  grounds: { type: String, required: true },
  baseVersion: { type: Number, required: true },
  status: { type: String, enum: ['pending', 'accepted', 'rejected'], default: 'pending' },
  submittedAt: { type: Date, required: true },
  seq: { type: Number, required: true },
  ruledBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  ruledAt: { type: Date, default: null },
  rulingReason: { type: String, default: '' },
  certifiedScore: { type: Number, default: null },
  reviewedVersion: { type: Number, default: null },
});

const auditSchema = new mongoose.Schema({
  event: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', default: null },
  eventCode: { type: String, default: '' },
  action: { type: String, required: true },
  actor: { type: String, required: true }, // user name/email or 'System'
  actorRole: { type: String, default: '' },
  festivalTime: { type: Date, required: true },
  before: { type: mongoose.Schema.Types.Mixed, default: null },
  after: { type: mongoose.Schema.Types.Mixed, default: null },
  seq: { type: Number, required: true },
});

// Idempotency: an identical retried request leaves one recorded outcome.
const operationSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true },
  actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  route: { type: String, required: true },
  fingerprint: { type: String, required: true },
  statusCode: { type: Number, required: true },
  response: { type: mongoose.Schema.Types.Mixed, default: null },
  createdAt: { type: Date, required: true },
});

module.exports = {
  Venue: mongoose.model('Venue', venueSchema),
  Payment: mongoose.model('Payment', paymentSchema),
  Refund: mongoose.model('Refund', refundSchema),
  Attendance: mongoose.model('Attendance', attendanceSchema),
  JudgeAssignment: mongoose.model('JudgeAssignment', judgeAssignmentSchema),
  Evaluation: mongoose.model('Evaluation', evaluationSchema),
  Publication: mongoose.model('Publication', publicationSchema),
  Appeal: mongoose.model('Appeal', appealSchema),
  Audit: mongoose.model('Audit', auditSchema),
  Operation: mongoose.model('Operation', operationSchema),
};
