const WINDOW_MS = 60_000
const LIMIT = 120
const MAX_BUCKETS = 2048

const buckets = new Map()

function clientKey(req) {
  const fwd = req.headers?.['x-forwarded-for']
  if (typeof fwd === 'string' && fwd.trim()) return fwd.split(',')[0].trim()
  if (Array.isArray(fwd) && fwd[0]) return String(fwd[0]).split(',')[0].trim()
  return req.socket?.remoteAddress || 'unknown'
}

/**
 * In-memory per-instance fixed-window rate limiter emitting standard RFC RateLimit headers.
 * Returns `{ allowed, limit, remaining, resetSeconds }`.
 */
export function applyRateLimit(req, res) {
  const now = Date.now()
  const key = clientKey(req)
  let bucket = buckets.get(key)
  if (!bucket || now >= bucket.resetAt) {
    if (buckets.size >= MAX_BUCKETS) {
      for (const [k, b] of buckets) {
        if (now >= b.resetAt) buckets.delete(k)
      }
      if (buckets.size >= MAX_BUCKETS) {
        const oldest = buckets.keys().next().value
        if (oldest !== undefined) buckets.delete(oldest)
      }
    }
    bucket = { count: 0, resetAt: now + WINDOW_MS }
    buckets.set(key, bucket)
  }
  bucket.count += 1
  const remaining = Math.max(0, LIMIT - bucket.count)
  const resetSeconds = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000))

  res.setHeader('RateLimit-Policy', `${LIMIT};w=${WINDOW_MS / 1000}`)
  res.setHeader('RateLimit-Limit', String(LIMIT))
  res.setHeader('RateLimit-Remaining', String(remaining))
  res.setHeader('RateLimit-Reset', String(resetSeconds))

  const allowed = bucket.count <= LIMIT
  if (!allowed) {
    res.setHeader('Retry-After', String(resetSeconds))
  }
  return { allowed, limit: LIMIT, remaining, resetSeconds }
}
