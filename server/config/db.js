import mongoose from 'mongoose';

/**
 * Sanitizes MongoDB connection URI to automatically URL-encode passwords
 * that contain special characters like '@', ':', '/', or '?'
 */
export const sanitizeMongoUri = (rawUri = '') => {
  if (!rawUri) return 'mongodb://127.0.0.1:27017/mailflow';

  const trimmed = rawUri.trim();

  // Pattern: scheme://username:password@host/path
  const srvMatch = trimmed.match(/^(mongodb(?:\+srv)?:\/\/)([^:]+):(.*)@([^/?#]+)(.*)$/);
  if (srvMatch) {
    const scheme = srvMatch[1];
    const username = srvMatch[2];
    const rawPassword = srvMatch[3];
    const host = srvMatch[4];
    const rest = srvMatch[5] || '';

    // If password is not already encoded, encode it
    let encodedPassword = rawPassword;
    try {
      if (decodeURIComponent(rawPassword) === rawPassword) {
        encodedPassword = encodeURIComponent(rawPassword);
      }
    } catch {
      encodedPassword = encodeURIComponent(rawPassword);
    }

    // Ensure database name is present
    let finalRest = rest;
    if (!finalRest || finalRest === '/' || finalRest.startsWith('/?')) {
      finalRest = '/mailflow' + (finalRest.startsWith('/?') ? finalRest.substring(1) : '?retryWrites=true&w=majority');
    }

    return `${scheme}${username}:${encodedPassword}@${host}${finalRest}`;
  }

  return trimmed;
};

export const connectDB = async () => {
  const rawUri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/mailflow';
  const uri = sanitizeMongoUri(rawUri);

  try {
    const conn = await mongoose.connect(uri, {
      serverSelectionTimeoutMS: 8000,
    });
    console.log(`[MongoDB] Connected successfully to: ${conn.connection.host}/${conn.connection.name}`);
    return conn;
  } catch (err) {
    console.warn(`[MongoDB Warning] Primary connection to ${uri.replace(/:[^:@]+@/, ':****@')} failed: ${err.message}`);
    console.log('[MongoDB] Checking fallback options...');

    // Localhost fallback
    try {
      const fallbackUri = 'mongodb://127.0.0.1:27017/mailflow';
      const conn = await mongoose.connect(fallbackUri, {
        serverSelectionTimeoutMS: 5000,
      });
      console.log(`[MongoDB] Connected via local fallback to ${fallbackUri}`);
      return conn;
    } catch (fallbackErr) {
      console.error('[MongoDB Error] Could not connect to MongoDB Atlas or local daemon.');
      throw err;
    }
  }
};
