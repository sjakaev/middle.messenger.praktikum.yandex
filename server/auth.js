import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import db, { DATA_DIR } from './db.js';

export const COOKIE_NAME = 'authCookie';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

// scrypt is slow on purpose; the async one keeps the server answering others meanwhile.
const scrypt = promisify(crypto.scrypt);

export async function hashPassword(password) {
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = await scrypt(password, salt, 64);
    return `${salt}:${hash.toString('hex')}`;
}

export async function verifyPassword(password, stored) {
    const [salt, hash] = String(stored).split(':');
    if (!salt || !hash) {
        return false;
    }
    const candidate = await scrypt(password, salt, 64);
    return crypto.timingSafeEqual(candidate, Buffer.from(hash, 'hex'));
}

// Before signing in the browser asks for the user's salt. A login nobody has
// gets a made-up salt that is the same every time, so the answer does not tell
// which logins exist. The secret behind it is created once and kept with the data.
const SALT_SECRET_FILE = path.join(DATA_DIR, 'kdf-secret');

function loadSaltSecret() {
    if (fs.existsSync(SALT_SECRET_FILE)) {
        return fs.readFileSync(SALT_SECRET_FILE, 'utf8').trim();
    }
    const secret = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(SALT_SECRET_FILE, secret, { mode: 0o600 });
    return secret;
}

const saltSecret = loadSaltSecret();

export const fakeSalt = (login) => crypto.createHmac('sha256', saltSecret)
    .update(String(login)).digest('hex').slice(0, 32);

// The database keeps only a hash of the session token: a copy of the
// database alone does not let anyone sign in as its users.
export const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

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
        .get(hashToken(token), Date.now());
    return session?.user_id ?? null;
}

// Over HTTPS the app can also run embedded in another site (the portfolio opens it in an
// iframe). SameSite=None lets the browser keep the cookie there; Partitioned ties it to the
// embedding site, so no other site can ride on the session. Plain HTTP (local dev) cannot
// use SameSite=None, so it keeps Lax.
function cookieOptions(req) {
    return req.secure
        ? {
            httpOnly: true, secure: true, sameSite: 'none', partitioned: true,
        }
        : { httpOnly: true, sameSite: 'lax' };
}

// Sessions started before the cookie became partitioned live in a separate, unpartitioned
// cookie with the same name. Drop it, or it would keep a user signed in after logout.
// Safe to remove once those sessions have expired (SESSION_TTL_MS after this ships).
function clearLegacyCookie(res) {
    res.clearCookie(COOKIE_NAME, { httpOnly: true, sameSite: 'lax' });
}

export function startSession(req, res, userId) {
    const token = crypto.randomBytes(32).toString('hex');
    db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(Date.now());
    db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)')
        .run(hashToken(token), userId, Date.now() + SESSION_TTL_MS);
    clearLegacyCookie(res);
    res.cookie(COOKIE_NAME, token, { ...cookieOptions(req), maxAge: SESSION_TTL_MS });
}

export function endSession(req, res) {
    const token = readCookie(req);
    if (token) {
        db.prepare('DELETE FROM sessions WHERE token = ?').run(hashToken(token));
    }
    clearLegacyCookie(res);
    res.clearCookie(COOKIE_NAME, cookieOptions(req));
}

// After a password change every other device has to sign in again.
export function endOtherSessions(req, userId) {
    const token = readCookie(req) ?? '';
    db.prepare('DELETE FROM sessions WHERE user_id = ? AND token != ?')
        .run(userId, hashToken(token));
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
