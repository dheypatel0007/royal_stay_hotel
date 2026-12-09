const mongoose = require('mongoose');
const { LocalModel } = require('./localStore');

let activeDbMode = 'local'; // 'atlas' | 'local'
const registeredModels = {};

async function connectDatabase() {
  const uri = (process.env.MONGODB_URI || '').trim();
  const modePref = (process.env.DB_MODE || 'auto').toLowerCase();
  const isProd = process.env.NODE_ENV === 'production';

  if (isProd && modePref !== 'local' && !uri) {
    throw new Error('[DB] MONGODB_URI is required in production. Refusing to fall back to local JSON storage.');
  }

  if (uri && modePref !== 'local') {
    try {
      await mongoose.connect(uri, {
        serverSelectionTimeoutMS: 8000,
      });
      activeDbMode = 'atlas';
      console.log('[DB] Connected to MongoDB Atlas');
      return activeDbMode;
    } catch (err) {
      if (isProd || modePref === 'atlas') {
        throw new Error(`[DB] MongoDB Atlas connection failed in ${isProd ? 'production' : 'atlas'} mode: ${err.message}`);
      }
      console.warn(`[DB] MongoDB Atlas connection failed (${err.message}). Falling back to persistent local store.`);
    }
  }

  activeDbMode = 'local';
  console.log('[DB] Running in persistent local store mode (server/data/db). Set MONGODB_URI in server/.env for MongoDB Atlas.');
  return activeDbMode;
}

function getDbMode() {
  return activeDbMode;
}

function createModel(collectionName, schema) {
  const mongooseModel = mongoose.models[collectionName] || mongoose.model(collectionName, schema, collectionName);
  const localModel = new LocalModel(collectionName, schema);

  const proxy = new Proxy(
    {},
    {
      get(_, prop) {
        const target = activeDbMode === 'atlas' ? mongooseModel : localModel;
        const val = target[prop];
        if (typeof val === 'function') {
          return val.bind(target);
        }
        return val;
      },
    }
  );

  registeredModels[collectionName] = { proxy, mongooseModel, localModel };
  return proxy;
}

function getAllRegisteredModels() {
  return registeredModels;
}

module.exports = {
  connectDatabase,
  getDbMode,
  createModel,
  getAllRegisteredModels,
};
