const mongoose = require('mongoose');

const cache = globalThis.__shrinkrMongooseCache ||
  (globalThis.__shrinkrMongooseCache = { connection: null, promise: null });

async function connectDb() {
  if (!process.env.MONGODB_URI) {
    const error = new Error('MONGODB_URI is not configured.');
    error.code = 'DATABASE_CONFIGURATION';
    throw error;
  }

  if (cache.connection && mongoose.connection.readyState === 1) {
    return cache.connection;
  }
  if (cache.connection && mongoose.connection.readyState === 0) {
    cache.connection = null;
    cache.promise = null;
  }

  if (!cache.promise) {
    cache.promise = mongoose.connect(process.env.MONGODB_URI, {
      serverSelectionTimeoutMS: 8000
    }).then((instance) => {
      cache.connection = instance;
      return instance;
    }).catch((error) => {
      cache.promise = null;
      throw error;
    });
  }
  return cache.promise;
}

module.exports = { connectDb };
