require('dotenv').config({ path: require('path').join(__dirname, '../.env') });

const { connectDatabase } = require('./db/connection');
const { startAutomaticBackupScheduler } = require('./utils/backup');
const { createApp } = require('./app');

const PORT = Number(process.env.PORT) || 5000;

async function start() {
  await connectDatabase();
  if (process.env.ALLOW_STARTUP_SEED === 'true' && process.env.NODE_ENV !== 'production') {
    const { seedIfEmpty } = require('./seed');
    await seedIfEmpty();
  }
  startAutomaticBackupScheduler();

  const app = createApp();
  app.listen(PORT, () => {
    console.log(`\n[ROYAL STAY HOTEL] Server running on http://localhost:${PORT}`);
  });
}

start().catch((err) => {
  console.error('[Startup Error]', err);
  process.exit(1);
});
