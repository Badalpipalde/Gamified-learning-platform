const SyncOperation = require('../models/SyncOperation');

/**
 * Idempotency middleware for offline sync mutations.
 * Activated only when X-Idempotency-Key header is sent by an authenticated client.
 * Prevents duplicate DB mutations on retries/reconnects while replaying prior 2xx results.
 */
const idempotency = async (req, res, next) => {
  const rawKey = req.headers['x-idempotency-key'];
  const key = typeof rawKey === 'string' ? rawKey.trim() : '';

  if (!key || !req.user?._id) {
    return next();
  }

  if (key.length > 128) {
    return res.status(400).json({ message: 'Invalid idempotency key length' });
  }

  const userId = req.user._id;
  let lock;

  try {
    lock = await SyncOperation.create({
      userId,
      clientOperationId: key,
      method: req.method,
      path: req.originalUrl,
      state: 'processing',
    });
  } catch (err) {
    if (err.code === 11000) {
      const existing = await SyncOperation.findOne({ userId, clientOperationId: key }).lean();
      if (existing?.state === 'completed') {
        res.setHeader('X-Idempotent-Replay', 'true');
        return res.status(existing.statusCode || 200).json(existing.responseBody);
      }
      if (existing?.state === 'processing') {
        return res.status(409).json({
          message: 'Operation with this idempotency key is already being processed',
          code: 'DUPLICATE_IN_FLIGHT',
        });
      }
      // Race where the conflicting processing doc was just cleaned up: retry once
      return next();
    }
    console.error('Idempotency lock error:', err);
    return next();
  }

  const origJson = res.json.bind(res);
  let settled = false;

  const cleanupProcessingLock = () => {
    if (!settled) {
      settled = true;
      SyncOperation.deleteOne({ _id: lock._id }).catch(() => {});
    }
  };

  res.on('close', () => {
    if (!res.writableEnded) {
      cleanupProcessingLock();
    }
  });

  res.json = async (body) => {
    res.json = origJson;
    if (settled) {
      return origJson(body);
    }
    settled = true;

    try {
      if (res.statusCode >= 200 && res.statusCode < 300) {
        await SyncOperation.updateOne(
          { _id: lock._id },
          {
            $set: {
              state: 'completed',
              statusCode: res.statusCode,
              responseBody: body,
            },
          }
        );
      } else {
        await SyncOperation.deleteOne({ _id: lock._id });
      }
    } catch (persistErr) {
      console.error('Idempotency save error:', persistErr);
    }

    return origJson(body);
  };

  return next();
};

module.exports = idempotency;
