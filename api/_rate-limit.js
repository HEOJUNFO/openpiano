const WINDOW_MS = 60_000
const LIMIT = 120
const MAX_BUCKETS = 2048

const buckets = new Map()

function lastHop(value) {
  const raw = Array.isArray(value) ? value[value.length - 1] : value
  if (typeof raw !== 'string') return ''
  const parts = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  return parts[parts.length - 1] ?? ''
}

function clientKey(req) {
  const headers = req.headers ?? {}
  // Prefer edge-populated single-IP headers before falling back to X-Forwarded-For rightmost hop.
  const realIp = typeof headers['x-real-ip'] === 'string' ? headers['x-real-ip'].trim() : ''
  if (realIp) return realIp
  const vercelFwd = lastHop(headers['x-vercel-forwarded-for'])
  if (vercelFwd) return vercelFwd
  const fwd = lastHop(headers['x-forwarded-for'])
  if (fwd) return fwd
  return req.socket?.remoteAddress || 'unknown'
}

export function setApiHeaders(res, { methods, allowHeaders, exposeHeaders }) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', methods)
  res.setHeader('Access-Control-Allow-Headers', allowHeaders)
  res.setHeader('Access-Control-Expose-Headers', exposeHeaders)
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
  res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains')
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
