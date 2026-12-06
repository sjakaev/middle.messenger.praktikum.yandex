// Protection that is not about a single feature: response headers, the origin
// check for changing requests and limits on how often something may be tried.

// Sites allowed to show the messenger in a frame: the portfolio and local dev.
const FRAME_ANCESTORS = [
    "'self'", 'https://siakaev.online', 'https://www.siakaev.online', 'http://localhost:*',
].join(' ');

// Handlebars compiles the templates in the browser with new Function(), hence
// 'unsafe-eval'; styles come inline from the templates and from scripts.
const contentSecurityPolicy = (host) => [
    "default-src 'self'",
    "script-src 'self' 'unsafe-eval'",
    "style-src 'self' 'unsafe-inline'",
    // blob: pictures of encrypted chats, opened in the browser.
    "img-src 'self' data: blob:",
    "font-src 'self'",
    `connect-src 'self' wss://${host} ws://${host}`,
    "worker-src 'self'",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    `frame-ancestors ${FRAME_ANCESTORS}`,
].join('; ');

export function securityHeaders(req, res, next) {
    res.setHeader('Content-Security-Policy', contentSecurityPolicy(req.get('host')));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    if (req.secure) {
        res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    }
    next();
}

// The session cookie is SameSite=None (the portfolio embeds the app), so the
// browser sends it with requests started by other sites too. Requests that
// change something must come from the messenger's own pages.
export function sameOriginOnly(req, res, next) {
    const origin = req.get('origin');
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method) || !origin) {
        next();
        return;
    }
    let originHost = null;
    try {
        originHost = new URL(origin).host;
    } catch {
        // an unparsable Origin is treated as foreign
    }
    if (originHost !== req.get('host')) {
        res.status(403).json({ reason: 'Cross-site request' });
        return;
    }
    next();
}

// A fixed-window counter kept in memory: enough for one server process.
export function rateLimit({ windowMs, max, key }) {
    const hits = new Map();
    setInterval(() => {
        const now = Date.now();
        hits.forEach((entry, name) => {
            if (entry.resetAt <= now) {
                hits.delete(name);
            }
        });
    }, windowMs).unref();

    return (req, res, next) => {
        const name = key(req);
        const now = Date.now();
        let entry = hits.get(name);
        if (!entry || entry.resetAt <= now) {
            entry = { count: 0, resetAt: now + windowMs };
            hits.set(name, entry);
        }
        entry.count += 1;
        if (entry.count > max) {
            res.setHeader('Retry-After', Math.ceil((entry.resetAt - now) / 1000));
            res.status(429).json({ reason: 'Too many attempts, try again later' });
            return;
        }
        next();
    };
}

// Express 4 does not catch errors of async handlers by itself.
export const handleAsync = (handler) => (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch(next);
};
