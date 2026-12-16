import 'dotenv/config';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { User, Driver, Vehicle, Customer, Trip } from './models.js';

await mongoose.connect(process.env.MONGO_URI);
if (await User.exists({})) {
  console.log('Database already has users. Nothing seeded.');
} else {
  const { ADMIN_EMAIL: email, ADMIN_PASSWORD: password } = process.env;
  if (!email || !password || password.length < 8) throw new Error('Set ADMIN_EMAIL and ADMIN_PASSWORD (8+ characters) in .env');
  await User.create({ name: 'Admin', email, role: 'admin', passwordHash: await bcrypt.hash(password, 10) });
  if (process.argv.includes('--sample')) {
    const n = i => String(i + 1).padStart(3, '0');
    // Made-up names for demonstration only.
    const first = ['Amit', 'Ravi', 'Suresh', 'Vijay', 'Manoj', 'Deepak', 'Rajesh', 'Sanjay', 'Arun', 'Imran'];
    const last = ['Sharma', 'Verma', 'Singh', 'Kumar', 'Yadav', 'Gupta', 'Khan', 'Mehta', 'Nair', 'Das'];
    const drivers = await Driver.insertMany(Array.from({ length: 100 }, (_, i) => ({
      code: `DRV-${n(i)}`, name: `${first[i % 10]} ${last[(i + Math.floor(i / 10)) % 10]}` })));
    const vehicles = await Vehicle.insertMany(Array.from({ length: 100 }, (_, i) => ({ name: `TRK-${n(i)}` })));
    const customers = await Customer.insertMany(['Sample Customer A', 'Sample Customer B', 'Sample Customer C'].map(name => ({ name })));
    const now = new Date();
    const date = new Date(now - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
    const hh = h => String(h).padStart(2, '0') + ':00';
    await Trip.insertMany(drivers.slice(0, 70).map((d, i) => ({
      date, start: hh(6 + i % 10), end: hh(8 + i % 10), driver: d._id, vehicle: vehicles[i]._id,
      customer: customers[i % 3]._id, pickup: 'Depot', dropoff: `Site ${1 + i % 9}`,
      status: i % 3 ? 'confirmed' : 'draft' })));
  }
  console.log('Seeded.');
}
await mongoose.disconnect();