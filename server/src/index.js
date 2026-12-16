import 'dotenv/config';
import http from 'node:http';
import path from 'node:path';
import { existsSync } from 'node:fs';
import express from 'express';
import mongoose from 'mongoose';
import { Server } from 'socket.io';
import { createApp, userFromToken } from './app.js';

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.startsWith('change-me'))
  throw new Error('Set a long random JWT_SECRET in server/.env');
await mongoose.connect(process.env.MONGO_URI);

let io;
const app = createApp(what => io.emit('changed', what));
const dist = path.resolve(import.meta.dirname, '../../client/dist');
if (existsSync(dist)) app.use(express.static(dist));
const server = http.createServer(app);
io = new Server(server);
io.use(async (socket, next) =>
  await userFromToken(socket.handshake.auth?.token) ? next() : next(new Error('unauthorised')));
const port = process.env.PORT || 4000;
server.listen(port, () => console.log(`Scheduler on http://localhost:${port}`));
