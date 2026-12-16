import 'dotenv/config';
import http from 'node:http';
import path from 'node:path';
import { existsSync } from 'node:fs';
import express from 'express';
import mongoose from 'mongoose';
import { Server } from 'socket.io';
import bcrypt from 'bcryptjs';
import { createApp, userFromToken } from './app.js';
import { User } from './models.js';

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.startsWith('change-me'))
  throw new Error('Set a long random JWT_SECRET in server/.env');
await mongoose.connect(process.env.MONGO_URI);

const email = String(process.env.ADMIN_EMAIL ?? '').toLowerCase().trim();
const password = String(process.env.ADMIN_PASSWORD ?? '');
if (!email || password.length < 8) {
  if (!await User.exists({}))
    throw new Error('Set ADMIN_EMAIL and ADMIN_PASSWORD (8+ characters) before starting');
} else {
  await User.updateOne(
    { email },
    { $set: {
      name: 'Admin',
      email,
      role: 'admin',
      active: true,
      passwordHash: await bcrypt.hash(password, 10)
    } },
    { upsert: true }
  );
  console.log(`Synced admin account: ${email}`);
}

let io;
const app = createApp(what => io.emit('changed', what));
const dist = path.resolve(import.meta.dirname, '../../client/dist');
if (existsSync(dist)) {
  app.use(express.static(dist));
  app.get('/{*path}', (req, res, next) => {
    if (req.path.startsWith('/api/') || req.path.startsWith('/respond/'))
      return next();
    res.sendFile(path.join(dist, 'index.html'));
  });
}
const server = http.createServer(app);
io = new Server(server);
io.use(async (socket, next) =>
  await userFromToken(socket.handshake.auth?.token) ? next() : next(new Error('unauthorised')));
const port = process.env.PORT || 4000;
server.listen(port, () => console.log(`Scheduler on http://localhost:${port}`));
