// Creates the admin, or resets its password, in the database named by MONGO_URI.
import 'dotenv/config';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { User } from './models.js';

const { MONGO_URI, ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;
if (!MONGO_URI || !ADMIN_EMAIL || !ADMIN_PASSWORD || ADMIN_PASSWORD.length < 8)
  throw new Error('Set MONGO_URI, ADMIN_EMAIL and ADMIN_PASSWORD (8+ characters)');

await mongoose.connect(MONGO_URI);
console.log(`Connected to ${mongoose.connection.host}, database "${mongoose.connection.name}"`);
const email = ADMIN_EMAIL.toLowerCase().trim();
await User.updateOne({ email },
  { $set: { passwordHash: await bcrypt.hash(ADMIN_PASSWORD, 10), role: 'admin', active: true },
    $setOnInsert: { name: 'Admin' } },
  { upsert: true });
console.log(`Password set for ${email}. You can sign in now.`);
await mongoose.disconnect();