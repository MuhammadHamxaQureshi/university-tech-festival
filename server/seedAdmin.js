require('dotenv').config();
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const User = require('./models/User');

async function seedAdmin() {
  const name = process.env.ADMIN_NAME;
  const email = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;

  if (!name || !email || !password) {
    console.log('ADMIN_NAME, ADMIN_EMAIL and ADMIN_PASSWORD are required.');
    process.exit(1);
  }

  await mongoose.connect(process.env.MONGO_URI);

  const passwordHash = await bcrypt.hash(password, 10);
  await User.findOneAndUpdate(
    { email },
    { name, email, passwordHash, role: 'admin', university: 'University', division: '' },
    { upsert: true, new: true }
  );

  console.log('Admin account ready: ' + email);
  await mongoose.disconnect();
}

seedAdmin().catch((error) => {
  console.log('Admin seed failed');
  console.log(error.message);
  process.exit(1);
});