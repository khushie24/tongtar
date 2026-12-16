import mongoose from 'mongoose';
const { Schema, model } = mongoose;
const opts = { timestamps: true };
const text = { type: String, trim: true, default: '' };
const name = { type: String, trim: true, required: true };

export const User = model('User', new Schema({
  name,
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  passwordHash: { type: String, required: true },
  role: { type: String, enum: ['admin', 'scheduler', 'viewer'], default: 'viewer' },
  active: { type: Boolean, default: true }
}, opts));

export const Driver = model('Driver', new Schema({
  name, code: text, phone: text, email: text,
  unavailable: [String], // YYYY-MM-DD
  active: { type: Boolean, default: true }
}, opts));

export const Vehicle = model('Vehicle', new Schema({
  name, plate: text,
  status: { type: String, enum: ['available', 'unavailable'], default: 'available' },
  active: { type: Boolean, default: true }
}, opts));

export const Customer = model('Customer', new Schema({
  name, contract: text, active: { type: Boolean, default: true }
}, opts));

const tripSchema = new Schema({
  date: { type: String, required: true },
  start: { type: String, required: true },
  end: { type: String, required: true },
  driver: { type: Schema.Types.ObjectId, ref: 'Driver', default: null },
  vehicle: { type: Schema.Types.ObjectId, ref: 'Vehicle', default: null },
  customer: { type: Schema.Types.ObjectId, ref: 'Customer', default: null },
  pickup: text, dropoff: text, notes: text,
  status: { type: String, enum: ['draft', 'confirmed', 'cancelled'], default: 'draft' },
  version: { type: Number, default: 0 },
  emailStatus: { type: String, enum: ['none', 'sending', 'sent', 'logged', 'failed', 'skipped'], default: 'none' },
  emailError: text,
  ackHash: { type: String, select: false },
  confirmedByDriverAt: { type: Date, default: null }
}, opts);
const hideHash = (doc, out) => { delete out.ackHash; return out; };
tripSchema.set('toJSON', { transform: hideHash });
tripSchema.set('toObject', { transform: hideHash });
tripSchema.index({ date: 1, driver: 1 });
export const Trip = model('Trip', tripSchema);

export const Audit = model('Audit', new Schema({
  user: String, action: String, entity: String, entityId: String,
  before: Schema.Types.Mixed, after: Schema.Types.Mixed
}, opts));

export const RuleSet = model('RuleSet', new Schema({
  values: { type: Schema.Types.Mixed, default: {} }, fileName: text, uploadedBy: text
}, { ...opts, minimize: false }));