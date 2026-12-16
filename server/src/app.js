import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import multer from 'multer';
import mongoose from 'mongoose';
import { User, Driver, Vehicle, Customer, Trip, Audit, RuleSet } from './models.js';
import { HttpError, checkTrip, locked, isDate, currentRules, availabilityFor } from './rules.js';
import { driverSheet, readDrivers, planDrivers } from './driverImport.js';
import { sendTripEmail, emailBlocker, describe, page, newToken, hashToken } from './mail.js';
import { RULES, brokenRule, shiftDate } from './ruleset.js';
import { parseWorkbook, exportWorkbook, parseRules, ruleTemplate, validateRules } from './excel.js';

const pick = (src, keys) => Object.fromEntries(keys.filter(k => src?.[k] !== undefined).map(k => [k, src[k]]));
const TRIP_FIELDS = ['date', 'start', 'end', 'driver', 'vehicle', 'customer', 'pickup', 'dropoff', 'notes', 'status'];
const MASTERS = {
  drivers: [Driver, ['name', 'code', 'phone', 'email', 'unavailable', 'active']],
  vehicles: [Vehicle, ['name', 'plate', 'status', 'active']],
  customers: [Customer, ['name', 'contract', 'active']]
};

export async function userFromToken(token) {
  try {
    const { id } = jwt.verify(token, process.env.JWT_SECRET);
    const user = await User.findById(id);
    return user?.active ? user : null;
  } catch { return null; }
}

export function createApp(notify = () => {}, mailer = sendTripEmail) {
  const app = express();
  app.use(express.json({ limit: '1mb' }));
  const upload = multer({ limits: { fileSize: 5 * 1024 * 1024 } });
  const log = (req, action, entity, doc, before) => Audit.create({
    user: req.user.email, action, entity, entityId: String(doc._id), before,
    after: doc.toObject() });

  // Sets a fresh link on the trip (the caller saves it). Returns a function that sends the email.
  async function prepareEmail(trip) {
    const driver = trip.driver && await Driver.findById(trip.driver);
    const blocker = emailBlocker(trip, driver);
    trip.emailError = blocker ?? '';
    trip.emailStatus = blocker ? 'skipped' : 'sending';
    trip.ackHash = '';
    if (blocker) return null;
    const token = newToken(), hash = hashToken(token);
    trip.ackHash = hash;
    const vehicle = (await Vehicle.findById(trip.vehicle))?.name;
    return async () => {
      let result;
      try { result = { emailStatus: await mailer({ trip, driver, vehicle, token }), emailError: '' }; }
      catch (e) { console.error(e.message); result = { emailStatus: 'failed', emailError: e.message }; }
      await Trip.updateOne({ _id: trip._id, ackHash: hash }, result);
      notify('trips');
    };
  }
  const inBackground = send => send?.().catch(e => console.error(e));

  // Public pages for drivers. The long random token in the link is the only credential.
  async function findOffer(token) {
    const trip = await Trip.findOne({ ackHash: hashToken(token) });
    if (!trip || trip.status === 'cancelled') throw new HttpError(404, 'This link is no longer valid. Please contact your scheduler.');
    const vehicle = trip.vehicle && (await Vehicle.findById(trip.vehicle))?.name;
    return { trip, rows: describe(trip, vehicle) };
  }
  const respond = handler => async (req, res) => {
    res.set({ 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store' });
    try { res.send(await handler(req.params.token)); }
    catch (e) {
      if (!e.status) console.error(e);
      res.status(e.status ?? 500).send(page(e.status ? e.message : 'Something went wrong. Please contact your scheduler.'));
    }
  };
  app.get('/respond/:token', respond(async token => {
    const { trip, rows } = await findOffer(token);
    return trip.status === 'confirmed' ? page('This trip is already confirmed', rows) : page('Please confirm your trip', rows, true);
  }));
  app.post('/respond/:token', respond(token => locked(async () => {
    const { trip, rows } = await findOffer(token);
    if (trip.status !== 'confirmed') {
      const before = trip.toObject();
      trip.status = 'confirmed';
      trip.confirmedByDriverAt = new Date();
      trip.version += 1;
      await checkTrip(trip, trip._id, { applyRules: false });
      await trip.save();
      const driver = await Driver.findById(trip.driver);
      await Audit.create({ user: `driver: ${driver.name}`, action: 'confirm', entity: 'trip',
        entityId: trip.id, before, after: trip.toObject() });
      notify('trips');
    }
    return page('Thank you. Your trip is confirmed', rows);
  })));

  const failures = new Map(); // simple login throttle
  app.post('/api/login', async (req, res) => {
    const email = String(req.body?.email ?? '').toLowerCase().trim();
    const key = `${req.ip}|${email}`;
    const f = failures.get(key);
    if (f && f.count >= 5 && Date.now() - f.at < 15 * 60_000) throw new HttpError(429, 'Too many attempts. Try again in 15 minutes');
    const user = await User.findOne({ email });
    if (!user?.active || !await bcrypt.compare(String(req.body?.password ?? ''), user.passwordHash)) {
      failures.set(key, { count: (f?.count ?? 0) + 1, at: Date.now() });
      throw new HttpError(401, 'Wrong email or password');
    }
    failures.delete(key);
    res.json({ token: jwt.sign({ id: user.id }, process.env.JWT_SECRET, { expiresIn: '12h' }),
      user: { name: user.name, email: user.email, role: user.role } });
  });

  app.use('/api', async (req, res, next) => {
    req.user = await userFromToken((req.headers.authorization ?? '').replace('Bearer ', ''));
    if (!req.user) throw new HttpError(401, 'Please sign in');
    next();
  });
  const allow = (...roles) => (req, res, next) => {
    if (!roles.includes(req.user.role)) throw new HttpError(403, 'Your role cannot do this');
    next();
  };
  const canEdit = allow('admin', 'scheduler');

  for (const [path, [M, fields]] of Object.entries(MASTERS)) {
    app.get(`/api/${path}`, async (req, res) => res.json(await M.find().sort({ name: 1 })));
    app.post(`/api/${path}`, canEdit, async (req, res) => {
      const doc = await M.create(pick(req.body, fields));
      await log(req, 'create', path, doc);
      notify('masters');
      res.status(201).json(doc);
    });
    app.patch(`/api/${path}/:id`, canEdit, async (req, res) => {
      const doc = await M.findById(req.params.id);
      if (!doc) throw new HttpError(404, 'Not found');
      const before = doc.toObject();
      await doc.set(pick(req.body, fields)).save();
      await log(req, 'update', path, doc, before);
      notify('masters');
      res.json(doc);
    });
  }

  const range = q => {
    const from = q.from ?? q.date, to = q.to ?? from;
    if (!isDate(from) || !isDate(to)) throw new HttpError(400, 'Give a date, or from and to');
    return { date: { $gte: from, $lte: to } };
  };
  app.get('/api/trips', async (req, res) =>
    res.json(await Trip.find(range(req.query)).sort({ date: 1, start: 1 })));

  async function createTrip(req, data, { email = false } = {}) {
    const trip = new Trip(pick(data, TRIP_FIELDS));
    await checkTrip(trip);
    const send = email && trip.status === 'draft' ? await prepareEmail(trip) : null;
    await trip.save();
    await log(req, 'create', 'trip', trip);
    return { trip, send };
  }
  app.post('/api/trips', canEdit, async (req, res) => {
    const { trip, send } = await locked(() => createTrip(req, req.body, { email: true }));
    notify('trips');
    res.status(201).json(trip);
    inBackground(send);
  });
  app.patch('/api/trips/:id', canEdit, async (req, res) => {
    const { trip, send } = await locked(async () => {
      const doc = await Trip.findById(req.params.id);
      if (!doc) throw new HttpError(404, 'Trip not found');
      if (req.body.version !== doc.version)
        throw new HttpError(409, 'Someone else changed this trip. Reload and try again');
      const before = doc.toObject();
      doc.set(pick(req.body, TRIP_FIELDS));
      doc.version += 1;
      // Older trips stay editable (notes etc.); rules apply when the schedule changes or is confirmed.
      const applyRules = ['date', 'start', 'end', 'driver'].some(k => String(before[k]) !== String(doc[k]))
        || (before.status !== doc.status && doc.status !== 'draft');
      await checkTrip(doc, doc._id, { applyRules });
      // If what the driver was told has changed, the old link dies and they are asked again.
      // A scheduler switching the status to Confirmed (for example after a phone call) sends nothing.
      const changed = ['date', 'start', 'end', 'driver', 'vehicle', 'pickup', 'dropoff']
        .some(k => String(before[k]) !== String(doc[k]));
      let send = null;
      if (changed) {
        doc.confirmedByDriverAt = null;
        const manual = before.status !== 'confirmed' && doc.status === 'confirmed';
        if (manual) { doc.ackHash = ''; doc.emailStatus = 'none'; doc.emailError = ''; }
        else {
          send = await prepareEmail(doc);
          if (send) doc.status = 'draft';
        }
      }
      await doc.save();
      await log(req, 'update', 'trip', doc, before);
      return { trip: doc, send };
    });
    notify('trips');
    res.json(trip);
    inBackground(send);
  });

  // Send or resend the confirmation request for a saved draft trip.
  app.post('/api/trips/:id/email', canEdit, async (req, res) => {
    const { trip, send } = await locked(async () => {
      const doc = await Trip.findById(req.params.id);
      if (!doc) throw new HttpError(404, 'Trip not found');
      if (doc.status !== 'draft') throw new HttpError(409, 'Only draft trips need a confirmation');
      const send = await prepareEmail(doc);
      if (!send) throw new HttpError(400, doc.emailError);
      await doc.save();
      return { trip: doc, send };
    });
    res.json(trip);
    inBackground(send);
  });

  app.post('/api/import/preview', canEdit, upload.single('file'), async (req, res) => {
    if (!req.file) throw new HttpError(400, 'Choose a file');
    res.json(await parseWorkbook(req.file.buffer));
  });
  // Saves the rows the user confirmed, always as drafts. Clashing rows are reported, not saved.
  app.post('/api/import/commit', canEdit, async (req, res) => {
    const trips = req.body?.trips;
    if (!Array.isArray(trips) || trips.length > 2000) throw new HttpError(400, 'Send up to 2000 trips');
    const result = { saved: 0, failed: [] };
    await locked(async () => {
      for (const [i, t] of trips.entries()) {
        try { await createTrip(req, { ...t, status: 'draft' }); result.saved++; }
        catch (e) { result.failed.push({ index: i, error: e.message }); }
      }
    });
    notify('trips');
    res.json(result);
  });
  app.get('/api/export', async (req, res) => {
    const trips = await Trip.find(range(req.query)).sort({ date: 1, start: 1 }).populate('driver vehicle customer');
    res.attachment('schedule.xlsx').send(Buffer.from(await exportWorkbook(trips)));
  });

  app.get('/api/drivers/export', canEdit, async (req, res) =>
    res.attachment('drivers.xlsx').send(Buffer.from(await driverSheet(await Driver.find().sort({ code: 1, name: 1 })))));
  app.post('/api/drivers/import/preview', canEdit, upload.single('file'), async (req, res) => {
    if (!req.file) throw new HttpError(400, 'Choose a file');
    res.json(planDrivers(await readDrivers(req.file.buffer), await Driver.find()));
  });
  app.post('/api/drivers/import', canEdit, async (req, res) => {
    const rows = req.body?.rows;
    if (!Array.isArray(rows) || rows.length > 2000) throw new HttpError(400, 'Send up to 2000 drivers');
    const result = { added: 0, updated: 0, skipped: 0 };
    await locked(async () => {
      // Checked again here, against the data as it is now.
      for (const p of planDrivers(rows, await Driver.find())) {
        if (p.errors.length) result.skipped++;
        else if (p.action === 'add') {
          await log(req, 'create', 'drivers', await Driver.create(p.data));
          result.added++;
        } else if (p.action === 'update') {
          const doc = await Driver.findById(p.id);
          const before = doc.toObject();
          await doc.set(p.data).save();
          await log(req, 'update', 'drivers', doc, before);
          result.updated++;
        }
      }
    });
    notify('masters');
    res.json(result);
  });

  app.post('/api/availability', async (req, res) =>
    res.json(await availabilityFor(req.body ?? {}, req.body?.ignoreId)));

  // Upcoming trips that would break the given rules. Nothing is changed.
  async function conflicts(values, from) {
    if (!isDate(from)) return [];
    const trips = await Trip.find({ status: { $ne: 'cancelled' }, date: { $gte: shiftDate(from, -1) } })
      .sort({ date: 1, start: 1 }).populate('driver');
    const byDriver = Map.groupBy(trips.filter(t => t.driver), t => t.driver.id);
    return trips.filter(t => t.date >= from).flatMap(t => {
      const others = (byDriver.get(t.driver?.id) ?? []).filter(o => o.id !== t.id);
      const reason = brokenRule(values, { date: t.date, start: t.start, end: t.end, driver: t.driver?.id }, others);
      return reason ? [{ date: t.date, start: t.start, end: t.end, driver: t.driver?.name ?? 'Unassigned', reason }] : [];
    });
  }
  const described = values => Object.entries(values).map(([k, v]) => ({ label: RULES[k]?.label ?? k, value: v }));

  app.get('/api/rules', async (req, res) => {
    const set = await RuleSet.findOne().sort({ createdAt: -1 });
    res.json({ rules: described(set?.values ?? {}), fileName: set?.fileName, uploadedBy: set?.uploadedBy, at: set?.createdAt });
  });
  app.get('/api/rules/template', async (req, res) =>
    res.attachment('scheduling-rules.xlsx').send(Buffer.from(await ruleTemplate(await currentRules()))));
  app.post('/api/rules/preview', allow('admin'), upload.single('file'), async (req, res) => {
    if (!req.file) throw new HttpError(400, 'Choose a file');
    const values = await parseRules(req.file.buffer);
    res.json({ values, rules: described(values), fileName: req.file.originalname,
      conflicts: await conflicts(values, req.query.from) });
  });
  app.post('/api/rules', allow('admin'), async (req, res) => {
    const values = validateRules(Object.entries(req.body?.values ?? {}));
    await locked(async () => {
      const before = await currentRules();
      const set = await RuleSet.create({ values, fileName: String(req.body.fileName ?? ''), uploadedBy: req.user.email });
      await Audit.create({ user: req.user.email, action: 'update', entity: 'rules', entityId: set.id, before, after: values });
    });
    notify('rules');
    res.status(201).json({ ok: true });
  });

  app.get('/api/audit', allow('admin'), async (req, res) =>
    res.json(await Audit.find().sort({ createdAt: -1 }).limit(200)));

  const safeUser = u => ({ _id: u.id, name: u.name, email: u.email, role: u.role, active: u.active });
  app.get('/api/users', allow('admin'), async (req, res) => res.json((await User.find()).map(safeUser)));
  app.post('/api/users', allow('admin'), async (req, res) => {
    const { password } = req.body ?? {};
    if (typeof password !== 'string' || password.length < 8) throw new HttpError(400, 'Password needs 8+ characters');
    const u = await User.create({ ...pick(req.body, ['name', 'email', 'role']), passwordHash: await bcrypt.hash(password, 10) });
    await Audit.create({ user: req.user.email, action: 'create', entity: 'user', entityId: u.id, after: safeUser(u) });
    res.status(201).json(safeUser(u));
  });

  app.use((err, req, res, next) => {
    let status = err.status ?? 500;
    if (err instanceof mongoose.Error.ValidationError || err instanceof mongoose.Error.CastError || err.name === 'MulterError') status = 400;
    if (err.code === 11000) status = 409;
    if (status === 500) console.error(err);
    res.status(status).json({ error: status === 500 ? 'Server error' : err.code === 11000 ? 'Already exists' : err.message });
  });
  return app;
}