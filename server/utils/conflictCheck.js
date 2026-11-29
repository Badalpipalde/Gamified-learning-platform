/**
 * Extracts client-expected updatedAt timestamp from header or body for optimistic concurrency checks.
 */
function getExpectedTimestamp(req) {
  const raw = req.headers['x-expected-updated-at'] || req.body?.expectedUpdatedAt;
  if (!raw) return null;
  const ts = new Date(raw).getTime();
  return Number.isNaN(ts) ? null : ts;
}

/**
 * Returns true when server updatedAt diverges from expected timestamp beyond 1s tolerance.
 */
function hasVersionConflict(docUpdatedAt, expectedTs) {
  if (!expectedTs || !docUpdatedAt) return false;
  return Math.abs(new Date(docUpdatedAt).getTime() - expectedTs) > 1000;
}

module.exports = { getExpectedTimestamp, hasVersionConflict };
