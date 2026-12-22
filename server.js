require('dotenv').config();
const connectDatabase = require('./config/database');
const cloudinary = require('./config/cloudinary');
const seedInitialData = require('./utils/seed');

const port = Number(process.env.PORT) || 3000;

async function start() {
  if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32) {
    throw new Error('SESSION_SECRET must contain at least 32 characters.');
  }
  if (process.env.NODE_ENV === 'production' && !cloudinary.isConfigured) {
    throw new Error('Cloudinary credentials are required in production.');
  }
  await connectDatabase();
  await seedInitialData();
  const app = require('./app');
  app.listen(port, () => console.log(`DEZELIO is listening on port ${port}.`));
}

start().catch((error) => {
  console.error('Application startup failed:', error);
  process.exitCode = 1;
});
