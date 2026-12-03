import crypto from 'node:crypto';
import db from './db.js';

export const COOKIE_NAME = 'authCookie';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export function hashPassword(password) {
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = crypto.scryptSync(password, salt, 64).toString('hex');
    return `${salt}:${hash}`;
}

export function verifyPassword(password, stored) {
    const [salt, hash] = stored.split(':');
    const candidate = crypto.scryptSync(password, salt, 64);
    return crypto.timingSafeEqual(candidate, Buffer.from(hash, 'hex'));
}

function readCookie(req) {
    const header = req.headers.cookie || '';
    const pair = header.split(';')
        .map((part) => part.trim().split('='))
        .find(([name]) => name === COOKIE_NAME);
    return pair?.[1];
}

export function getSessionUserId(req) {
    const token = readCookie(req);
    if (!token) {
        return null;
    }
    const session = db
        .prepare('SELECT user_id FROM sessions WHERE token = ? AND expires_at > ?')
        .get(token, Date.now());
    return session?.user_id ?? null;
}

export function startSession(req, res, userId) {
    const token = crypto.randomBytes(32).toString('hex');
    db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(Date.now());
    db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)')
        .run(token, userId, Date.now() + SESSION_TTL_MS);
    res.cookie(COOKIE_NAME, token, {
        httpOnly: true,
        sameSite: 'lax',
        secure: req.secure,
        maxAge: SESSION_TTL_MS,
    });
}

export function endSession(req, res) {
    const token = readCookie(req);
    if (token) {
        db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    }
    res.clearCookie(COOKIE_NAME);
}

export function requireAuth(req, res, next) {
    const userId = getSessionUserId(req);
    if (!userId) {
        res.status(401).json({ reason: 'Cookie is not valid' });
        return;
    }
    req.userId = userId;
    next();
}
