require('dotenv').config({ path: require('path').join(__dirname, '../../.env') });
const { connectDatabase } = require('../db/connection');
const { runBackup } = require('./backup');

(async () => {
  await connectDatabase();
  const res = await runBackup('cli');
  console.log('Backup completed:', res);
  process.exit(0);
})();
