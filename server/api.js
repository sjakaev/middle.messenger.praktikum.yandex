import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import multer from 'multer';
import db, { UPLOADS_DIR, CHAT_FILES_DIR } from './db.js';
import {
    hashPassword, verifyPassword, getSessionUserId, startSession, endSession, endOtherSessions,
    requireAuth, fakeSalt,
} from './auth.js';
import { sameOriginOnly, rateLimit, handleAsync } from './security.js';
import {
    issueSocketToken, closeChatSockets, notifyChat, deliver, postMessage, readContent,
    ENCRYPTED_CONTENT, MAX_ENCRYPTED_LENGTH,
} from './ws.js';
import {
    addMessage, befriendStubs, deleteMessage, editMessage, ensureDirectChat, ensureSavedChat,
    getMessage, hideMessage, isDirectChat, isEncryptedChat,
} from './friends.js';
import { PUBLIC_KEY, saveSubscription, removeSubscription } from './push.js';
import {
    saveAvatar, savePicture, saveEncryptedFile, UnreadableImageError,
} from './images.js';

// The user's own view: with the salt and the wrapped private key, which only
// their password can open.
const USER_FIELDS = `id, first_name, second_name, display_name, login, email, phone, avatar,
    gender, kdf_salt, public_key, encrypted_private_key`;
// What one user may see about another: no email, phone or gender.
const PUBLIC_USER_FIELDS = 'id, login, display_name, avatar, public_key';
const DEFAULT_AVATARS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'avatars');
// Files in server/avatars: a user gets a random one from the pool of their gender.
const DEFAULT_AVATAR_COUNTS = { male: 5, female: 5, neutral: 7 };
const GENDERS = ['male', 'female'];

function pickDefaultAvatar(gender) {
    const pool = GENDERS.includes(gender) ? gender : 'neutral';
    return `/default/${pool}-${crypto.randomInt(DEFAULT_AVATAR_COUNTS[pool]) + 1}.jpg`;
}

const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];

const PATTERNS = {
    first_name: /^[A-ZА-ЯЁ][a-zа-яёA-ZА-ЯЁ-]*$/,
    second_name: /^[A-ZА-ЯЁ][a-zа-яёA-ZА-ЯЁ-]*$/,
    login: /^(?=.*[A-Za-z])[A-Za-z0-9_-]{3,20}$/,
    email: /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]+$/,
    phone: /^\+?\d{10,15}$/,
    password: /^.{1,100}$/s,
    // Made by the browser from the password (see db.js): hex, base64.
    auth_key: /^[a-f0-9]{64}$/,
    kdf_salt: /^[a-f0-9]{32}$/,
    public_key: /^[A-Za-z0-9+/]{40,200}={0,2}$/,
    encrypted_private_key: /^[A-Za-z0-9+/]{40,1000}={0,2}$/,
};

const KEY_FIELDS = ['auth_key', 'kdf_salt', 'public_key', 'encrypted_private_key'];
// The answer to an account from before encryption signing in with the auth key
// alone: the browser then sends the password too, once (see utils/account.ts).
const UPGRADE_REQUIRED = 'Password upgrade required';

class ApiError extends Error {
    constructor(status, reason) {
        super(reason);
        this.status = status;
    }
}

function validate(body, required, optional = []) {
    required.forEach((field) => {
        const value = body?.[field];
        if (typeof value !== 'string' || !PATTERNS[field].test(value)) {
            throw new ApiError(400, `${field} is not valid`);
        }
    });
    optional.forEach((field) => {
        const value = body?.[field];
        if (value && (typeof value !== 'string' || !PATTERNS[field].test(value))) {
            throw new ApiError(400, `${field} is not valid`);
        }
    });
}

const OPTIONAL_PROFILE_FIELDS = ['first_name', 'second_name', 'email', 'phone'];

function rethrowUniqueViolation(error) {
    if (String(error.message).includes('UNIQUE')) {
        const field = error.message.includes('users.email') ? 'Email' : 'Login';
        throw new ApiError(409, `${field} already exists`);
    }
    throw error;
}

function getUser(id) {
    return db.prepare(`SELECT ${USER_FIELDS} FROM users WHERE id = ?`).get(id);
}

function requireMembership(chatId, userId) {
    const membership = db
        .prepare('SELECT role FROM chat_users WHERE chat_id = ? AND user_id = ?')
        .get(chatId, userId);
    if (!membership) {
        throw new ApiError(403, 'No chat');
    }
    return membership;
}

function requireGroupChat(chatId) {
    if (isDirectChat(chatId)) {
        throw new ApiError(400, 'Not available for this chat');
    }
}

function toUserIds(users) {
    if (!Array.isArray(users) || !users.length) {
        throw new ApiError(400, 'users is not valid');
    }
    return users.map(Number);
}

// Uploads stay in memory until they are re-encoded (server/images.js) and saved.
const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 5 * 1024 * 1024, files: 1 },
    fileFilter: (_req, file, callback) => {
        if (IMAGE_TYPES.includes(file.mimetype)) {
            callback(null, true);
        } else {
            callback(new ApiError(400, 'Only png, jpeg, gif and webp images are allowed'));
        }
    },
}).single('avatar');

// A replaced avatar is not used anywhere else: its file can go.
function removeUpload(avatar) {
    if (typeof avatar === 'string' && /^\/[a-f0-9]{32}\.(png|jpg|gif|webp)$/.test(avatar)) {
        fs.rm(path.join(UPLOADS_DIR, path.basename(avatar)), { force: true }, () => {});
    }
}

// Push services the browsers use. The server sends requests to the address of
// a subscription, so it must not be an arbitrary one.
const PUSH_HOSTS = [
    'fcm.googleapis.com', 'android.googleapis.com', 'updates.push.services.mozilla.com',
    'push.services.mozilla.com', 'web.push.apple.com', 'notify.windows.com',
];

const isPushEndpoint = (endpoint) => {
    try {
        const url = new URL(endpoint);
        return url.protocol === 'https:' && PUSH_HOSTS
            .some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`));
    } catch {
        return false;
    }
};

const FIFTEEN_MINUTES = 15 * 60 * 1000;
const signinLimits = [
    // guessing the password of one account
    rateLimit({ windowMs: FIFTEEN_MINUTES, max: 10, key: (req) => `${req.ip}|${req.body?.login}` }),
    // trying many accounts from one address
    rateLimit({ windowMs: FIFTEEN_MINUTES, max: 50, key: (req) => req.ip }),
];
const signupLimit = rateLimit({ windowMs: 60 * 60 * 1000, max: 10, key: (req) => req.ip });

// --- pictures in chats ---

const CHAT_FILE_NAME = /^[a-f0-9]{32}\.(png|jpg|gif|webp|bin)$/;
const MAX_CAPTION_LENGTH = 4000;

const chatFileUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 10 * 1024 * 1024, files: 1 },
    fileFilter: (req, file, callback) => {
        const isEncrypted = req.query.encrypted === '1';
        if (isEncrypted ? file.mimetype === 'application/octet-stream'
            : IMAGE_TYPES.includes(file.mimetype)) {
            callback(null, true);
        } else {
            callback(new ApiError(400, 'Only png, jpeg, gif and webp images can be sent'));
        }
    },
}).single('file');

// The caption of a picture: plain text, or the encrypted form of it.
function readCaption(req, isEncrypted) {
    const raw = String(req.body?.content ?? '');
    if (!isEncrypted) {
        return raw.trim().slice(0, MAX_CAPTION_LENGTH);
    }
    if (raw && (!ENCRYPTED_CONTENT.test(raw) || raw.length > MAX_ENCRYPTED_LENGTH)) {
        throw new ApiError(400, 'content is not valid');
    }
    return raw;
}

// Lists show "[photo]" for a picture sent without words.
const describeLastMessage = (content, file) => content || (file ? '[photo]' : '');

async function saveUploadedAvatar(req) {
    if (!req.file) {
        throw new ApiError(400, 'avatar is required');
    }
    return `/${await saveAvatar(req.file.buffer, UPLOADS_DIR)}`;
}

const api = express.Router();

api.use(sameOriginOnly);
api.use(express.json());

api.use('/resources/default', express.static(DEFAULT_AVATARS_DIR, { maxAge: '7d' }));
// Uploaded files get a new random name each time, so they never change.
api.use('/resources', express.static(UPLOADS_DIR, { immutable: true, maxAge: '365d' }));

// --- auth ---

// Unknown logins get a salt too (see fakeSalt), so this says nothing about who exists.
const saltLimit = rateLimit({ windowMs: FIFTEEN_MINUTES, max: 100, key: (req) => req.ip });

api.post('/auth/salt', saltLimit, (req, res) => {
    const login = String(req.body?.login ?? '');
    const user = db.prepare('SELECT kdf_salt FROM users WHERE login = ?').get(login);
    res.json({ salt: user?.kdf_salt ?? fakeSalt(login) });
});

api.post('/auth/signup', signupLimit, handleAsync(async (req, res) => {
    validate(req.body, ['login', ...KEY_FIELDS], OPTIONAL_PROFILE_FIELDS);
    const {
        first_name: firstName, second_name: secondName, login, email, phone,
        auth_key: authKey, kdf_salt: kdfSalt, public_key: publicKey,
        encrypted_private_key: encryptedPrivateKey,
    } = req.body;
    const gender = req.body.gender || null;
    if (gender && !GENDERS.includes(gender)) {
        throw new ApiError(400, 'gender is not valid');
    }

    const passwordHash = await hashPassword(authKey);
    try {
        const { lastInsertRowid } = db.prepare(`
            INSERT INTO users (
                first_name, second_name, display_name, login, email, phone, password_hash,
                gender, avatar, auth_version, kdf_salt, public_key, encrypted_private_key
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 2, ?, ?, ?)
        `).run(
            firstName || null,
            secondName || null,
            login,
            login,
            email || null,
            phone || null,
            passwordHash,
            gender,
            pickDefaultAvatar(gender),
            kdfSalt,
            publicKey,
            encryptedPrivateKey,
        );
        const id = Number(lastInsertRowid);
        befriendStubs(id);
        ensureSavedChat(id);
        startSession(req, res, id);
        res.json({ id });
    } catch (error) {
        rethrowUniqueViolation(error);
    }
}));

api.post('/auth/signin', ...signinLimits, handleAsync(async (req, res) => {
    if (getSessionUserId(req)) {
        throw new ApiError(400, 'User already in system');
    }
    validate(req.body, ['auth_key']);
    const { login, auth_key: authKey, password } = req.body;
    const user = db.prepare('SELECT id, password_hash, auth_version FROM users WHERE login = ?')
        .get(String(login));
    const incorrect = new ApiError(401, 'Login or password is incorrect');
    if (!user) {
        throw incorrect;
    }
    if (user.auth_version >= 2) {
        if (!await verifyPassword(authKey, user.password_hash)) {
            throw incorrect;
        }
    } else {
        // An account from before encryption: the password itself is checked
        // once more, then only the key made from it is kept.
        if (password === undefined) {
            throw new ApiError(409, UPGRADE_REQUIRED);
        }
        if (!await verifyPassword(String(password), user.password_hash)) {
            throw incorrect;
        }
        db.prepare('UPDATE users SET password_hash = ?, auth_version = 2 WHERE id = ?')
            .run(await hashPassword(authKey), user.id);
    }
    startSession(req, res, user.id);
    res.json('OK');
}));

api.post('/auth/logout', (req, res) => {
    endSession(req, res);
    res.json('OK');
});

api.use(requireAuth);

api.get('/auth/user', (req, res) => {
    res.json(getUser(req.userId));
});

// --- user ---

api.put('/user/profile', (req, res) => {
    validate(req.body, ['login'], OPTIONAL_PROFILE_FIELDS);
    const {
        first_name: firstName, second_name: secondName, display_name: displayName,
        login, email, phone,
    } = req.body;

    try {
        db.prepare(`
            UPDATE users
            SET first_name = ?, second_name = ?, display_name = ?, login = ?, email = ?, phone = ?
            WHERE id = ?
        `).run(
            firstName || null,
            secondName || null,
            String(displayName ?? '').slice(0, 40),
            login,
            email || null,
            phone || null,
            req.userId,
        );
    } catch (error) {
        rethrowUniqueViolation(error);
    }
    res.json(getUser(req.userId));
});

api.put('/user/profile/avatar', upload, handleAsync(async (req, res) => {
    const avatar = await saveUploadedAvatar(req);
    const previous = db.prepare('SELECT avatar FROM users WHERE id = ?').get(req.userId)?.avatar;
    db.prepare('UPDATE users SET avatar = ? WHERE id = ?').run(avatar, req.userId);
    removeUpload(previous);
    res.json(getUser(req.userId));
}));

// A new password: a new key to sign in with and the same private key wrapped anew.
api.put('/user/password', handleAsync(async (req, res) => {
    validate(req.body, ['kdf_salt', 'encrypted_private_key']);
    validate({ auth_key: req.body.old_auth_key }, ['auth_key']);
    validate({ auth_key: req.body.new_auth_key }, ['auth_key']);
    const user = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.userId);
    if (!await verifyPassword(req.body.old_auth_key, user.password_hash)) {
        throw new ApiError(400, 'Password is incorrect');
    }
    db.prepare(`
        UPDATE users SET password_hash = ?, kdf_salt = ?, encrypted_private_key = ? WHERE id = ?
    `).run(
        await hashPassword(req.body.new_auth_key),
        req.body.kdf_salt,
        req.body.encrypted_private_key,
        req.userId,
    );
    endOtherSessions(req, req.userId);
    res.json('OK');
}));

// The key pair of an account made before encryption, created on its first
// sign-in after it. It is set once: replacing it would lock the old messages.
api.put('/user/keys', (req, res) => {
    validate(req.body, ['public_key', 'encrypted_private_key']);
    const { changes } = db.prepare(`
        UPDATE users SET public_key = ?, encrypted_private_key = ?
        WHERE id = ? AND public_key IS NULL AND auth_version >= 2
    `).run(req.body.public_key, req.body.encrypted_private_key, req.userId);
    if (!changes) {
        throw new ApiError(409, 'Keys are already set');
    }
    res.json(getUser(req.userId));
});

// Finds people by the start of their login; a query has to name at least one
// character, so the list of all users cannot be read out page by page.
api.post('/user/search', (req, res) => {
    const query = String(req.body?.login ?? '').trim();
    if (!query) {
        res.json([]);
        return;
    }
    const login = query.replace(/[%_\\]/g, '\\$&');
    const users = db
        .prepare(`SELECT ${PUBLIC_USER_FIELDS} FROM users WHERE login LIKE ? ESCAPE '\\' LIMIT 10`)
        .all(`${login}%`);
    res.json(users);
});

// --- chats ---

api.get('/chats', (req, res) => {
    const rows = db.prepare(`
        SELECT c.id, c.title, c.avatar, c.created_by,
            (SELECT COUNT(*) FROM visible_messages m
             WHERE m.chat_id = c.id AND m.viewer_id = cu.user_id
                AND m.id > cu.last_read_id AND m.user_id != cu.user_id
            ) AS unread_count,
            lm.content AS lm_content, lm.file AS lm_file, lm.time AS lm_time,
            u.display_name, u.avatar AS user_avatar, u.login
        FROM chat_users cu
        JOIN chats c ON c.id = cu.chat_id
        LEFT JOIN messages lm
            ON lm.id = (
                SELECT id FROM visible_messages WHERE chat_id = c.id AND viewer_id = cu.user_id
                ORDER BY id DESC LIMIT 1
            )
        LEFT JOIN users u ON u.id = lm.user_id
        WHERE cu.user_id = ? AND c.is_direct = 0 AND c.title LIKE ? ESCAPE '\\'
        ORDER BY COALESCE(lm.id, 0) DESC, c.id DESC
    `).all(req.userId, `%${String(req.query.title ?? '').replace(/[%_\\]/g, '\\$&')}%`);

    res.json(rows.map((row) => ({
        id: row.id,
        title: row.title,
        avatar: row.avatar,
        created_by: row.created_by,
        unread_count: row.unread_count,
        last_message: row.lm_time ? {
            user: {
                login: row.login,
                display_name: row.display_name,
                avatar: row.user_avatar,
            },
            time: row.lm_time,
            content: describeLastMessage(row.lm_content, row.lm_file),
        } : null,
    })));
});

api.post('/chats', (req, res) => {
    const title = String(req.body?.title ?? '').trim().slice(0, 100);
    if (!title) {
        throw new ApiError(400, 'title is not valid');
    }
    const { lastInsertRowid } = db
        .prepare('INSERT INTO chats (title, created_by) VALUES (?, ?)')
        .run(title, req.userId);
    const id = Number(lastInsertRowid);
    db.prepare("INSERT INTO chat_users (chat_id, user_id, role) VALUES (?, ?, 'admin')")
        .run(id, req.userId);
    res.json({ id });
});

api.delete('/chats', (req, res) => {
    const chatId = Number(req.body?.chatId);
    const { role } = requireMembership(chatId, req.userId);
    if (role !== 'admin') {
        throw new ApiError(403, 'Only the chat creator can delete the chat');
    }
    const chat = db.prepare('SELECT id, title, avatar, created_by FROM chats WHERE id = ?')
        .get(chatId);
    db.prepare('DELETE FROM chats WHERE id = ?').run(chatId);
    fs.rm(path.join(CHAT_FILES_DIR, String(chatId)), { recursive: true, force: true }, () => {});
    closeChatSockets(chatId, undefined, 'Chat deleted');
    res.json({ userId: req.userId, result: chat });
});

// Any member of a group chat may rename it.
api.put('/chats/:id/title', (req, res) => {
    const chatId = Number(req.params.id);
    requireMembership(chatId, req.userId);
    requireGroupChat(chatId);
    const title = String(req.body?.title ?? '').trim().slice(0, 100);
    if (!title) {
        throw new ApiError(400, 'title is not valid');
    }
    db.prepare('UPDATE chats SET title = ? WHERE id = ?').run(title, chatId);
    notifyChat(chatId, { type: 'chat', title });
    const chat = db.prepare('SELECT id, title, avatar, created_by FROM chats WHERE id = ?')
        .get(chatId);
    res.json(chat);
});

api.get('/chats/:id/users', (req, res) => {
    const chatId = Number(req.params.id);
    requireMembership(chatId, req.userId);
    const users = db.prepare(`
        SELECT u.id, u.first_name, u.second_name, u.display_name, u.login, u.avatar,
            u.public_key, cu.role
        FROM chat_users cu JOIN users u ON u.id = cu.user_id
        WHERE cu.chat_id = ?
        ORDER BY cu.role, u.id
    `).all(chatId);
    res.json(users);
});

api.put('/chats/users', (req, res) => {
    const chatId = Number(req.body?.chatId);
    requireMembership(chatId, req.userId);
    requireGroupChat(chatId);
    const insert = db.prepare(`
        INSERT OR IGNORE INTO chat_users (chat_id, user_id)
        SELECT ?, id FROM users WHERE id = ?
    `);
    const added = toUserIds(req.body.users)
        .reduce((count, userId) => count + Number(insert.run(chatId, userId).changes), 0);
    if (!added) {
        throw new ApiError(400, 'User not found or already in chat');
    }
    res.json('OK');
});

api.delete('/chats/users', (req, res) => {
    const chatId = Number(req.body?.chatId);
    const { role } = requireMembership(chatId, req.userId);
    requireGroupChat(chatId);
    const userIds = toUserIds(req.body.users);
    const removesOnlySelf = userIds.every((userId) => userId === req.userId);
    if (role !== 'admin' && !removesOnlySelf) {
        throw new ApiError(403, 'Only the chat creator can remove other users');
    }
    const remove = db.prepare(
        "DELETE FROM chat_users WHERE chat_id = ? AND user_id = ? AND role != 'admin'",
    );
    userIds.forEach((userId) => {
        remove.run(chatId, userId);
        closeChatSockets(chatId, userId);
    });
    res.json('OK');
});

// --- friends ---

// Contacts, with the user's own Saved Messages chat pinned first.
api.get('/friends', (req, res) => {
    const saved = db.prepare(`
        SELECT c.id AS chat_id, lm.content AS lm_content, lm.file AS lm_file,
            lm.encrypted AS lm_encrypted, lm.time AS lm_time
        FROM chats c
        LEFT JOIN messages lm
            ON lm.id = (
                SELECT id FROM visible_messages WHERE chat_id = c.id AND viewer_id = c.created_by
                ORDER BY id DESC LIMIT 1
            )
        WHERE c.is_saved = 1 AND c.created_by = ?
    `).get(req.userId);
    const rows = db.prepare(`
        SELECT c.id AS chat_id, u.id, u.login, u.display_name, u.avatar, u.public_key,
            (SELECT COUNT(*) FROM visible_messages m
             WHERE m.chat_id = c.id AND m.viewer_id = me.user_id
                AND m.id > me.last_read_id AND m.user_id != me.user_id
            ) AS unread_count,
            lm.content AS lm_content, lm.file AS lm_file, lm.encrypted AS lm_encrypted,
            lm.time AS lm_time
        FROM chat_users me
        JOIN chats c ON c.id = me.chat_id AND c.is_direct = 1
        JOIN chat_users other ON other.chat_id = c.id AND other.user_id != me.user_id
        JOIN users u ON u.id = other.user_id
        LEFT JOIN messages lm
            ON lm.id = (
                SELECT id FROM visible_messages WHERE chat_id = c.id AND viewer_id = me.user_id
                ORDER BY id DESC LIMIT 1
            )
        WHERE me.user_id = ?
        ORDER BY COALESCE(lm.id, 0) DESC, c.id DESC
    `).all(req.userId);

    // An encrypted text is opened by the browser; "[photo]" without words is not encrypted.
    const lastMessage = (row) => (row.lm_time ? {
        content: describeLastMessage(row.lm_content, row.lm_file),
        encrypted: Boolean(row.lm_encrypted && row.lm_content),
        time: row.lm_time,
    } : null);

    res.json([
        ...(saved ? [{
            chat_id: saved.chat_id, saved: true, unread_count: 0, last_message: lastMessage(saved),
        }] : []),
        ...rows.map((row) => ({
            chat_id: row.chat_id,
            user: {
                id: row.id,
                login: row.login,
                display_name: row.display_name,
                avatar: row.avatar,
                public_key: row.public_key,
            },
            unread_count: row.unread_count,
            last_message: lastMessage(row),
        })),
    ]);
});

api.post('/friends', (req, res) => {
    const friend = db.prepare('SELECT id FROM users WHERE login = ?')
        .get(String(req.body?.login ?? '').trim());
    if (!friend) {
        throw new ApiError(404, 'User not found');
    }
    if (friend.id === req.userId) {
        throw new ApiError(400, 'You cannot add yourself');
    }
    res.json({ chat_id: ensureDirectChat(req.userId, friend.id).chatId });
});

// --- push notifications ---

api.get('/push/key', (_req, res) => {
    res.json({ key: PUBLIC_KEY });
});

api.post('/push/subscribe', (req, res) => {
    const { endpoint, keys } = req.body ?? {};
    const isValid = typeof endpoint === 'string' && isPushEndpoint(endpoint)
        && typeof keys?.p256dh === 'string' && typeof keys?.auth === 'string';
    if (!isValid) {
        throw new ApiError(400, 'subscription is not valid');
    }
    saveSubscription(req.userId, { endpoint, keys });
    res.json('OK');
});

api.post('/push/unsubscribe', (req, res) => {
    removeSubscription(String(req.body?.endpoint ?? ''));
    res.json('OK');
});

api.put('/chats/avatar', upload, handleAsync(async (req, res) => {
    const chatId = Number(req.body?.chatId);
    requireMembership(chatId, req.userId);
    requireGroupChat(chatId);
    const avatar = await saveUploadedAvatar(req);
    const previous = db.prepare('SELECT avatar FROM chats WHERE id = ?').get(chatId)?.avatar;
    db.prepare('UPDATE chats SET avatar = ? WHERE id = ?').run(avatar, chatId);
    removeUpload(previous);
    const chat = db.prepare('SELECT id, title, avatar, created_by FROM chats WHERE id = ?')
        .get(chatId);
    res.json(chat);
}));

// The browser encrypts, the server only insists on it: a browser that did not
// (the key failed to load, the friend got one a minute ago) is told so instead
// of leaving the message here in the open.
function requireEncryption(chatId, isEncrypted) {
    if (!isEncrypted && isEncryptedChat(chatId)) {
        throw new ApiError(409, 'This chat is encrypted now. Open it again and resend');
    }
}

const messageLimit = rateLimit({
    windowMs: 10 * 1000, max: 30, key: (req) => `message|${req.userId}`,
});

api.post('/chats/:id/messages', messageLimit, (req, res) => {
    const chatId = Number(req.params.id);
    requireMembership(chatId, req.userId);
    requireEncryption(chatId, req.body?.encrypted === true);
    const message = postMessage(chatId, req.userId, req.body ?? {});
    if (!message) {
        throw new ApiError(400, 'content is not valid');
    }
    res.json(message);
});

function requireMessage(req) {
    const chatId = Number(req.params.id);
    requireMembership(chatId, req.userId);
    const message = getMessage(chatId, req.userId, Number(req.params.messageId));
    if (!message) {
        throw new ApiError(404, 'Message not found');
    }
    return message;
}

function requireOwn(message, userId) {
    if (message.user_id !== userId) {
        throw new ApiError(403, 'This is not your message');
    }
}

api.put('/chats/:id/messages/:messageId', messageLimit, (req, res) => {
    const message = requireMessage(req);
    requireOwn(message, req.userId);
    if (message.file) {
        throw new ApiError(400, 'A picture cannot be edited');
    }
    const encrypted = req.body?.encrypted === true;
    requireEncryption(message.chat_id, encrypted);
    const content = readContent(req.body ?? {});
    if (!content) {
        throw new ApiError(400, 'content is not valid');
    }
    const edited = editMessage(message, content, encrypted);
    notifyChat(message.chat_id, { ...edited, type: 'edited' });
    res.json(edited);
});

// Any message can be removed from one's own sight, one's own also for everybody.
api.delete('/chats/:id/messages/:messageId', messageLimit, (req, res) => {
    const message = requireMessage(req);
    const event = { type: 'deleted', id: message.id };
    if (req.body?.for_everyone === true) {
        requireOwn(message, req.userId);
        deleteMessage(message.id);
        if (message.file) {
            const file = path.join(CHAT_FILES_DIR, String(message.chat_id), message.file);
            fs.rm(file, { force: true }, () => {});
        }
        notifyChat(message.chat_id, event);
    } else {
        hideMessage(message.id, req.userId);
        notifyChat(message.chat_id, event, req.userId);
    }
    res.json('OK');
});

// Sends a picture with an optional caption; the message goes out like any other.
const chatFileLimit = rateLimit({
    windowMs: 10 * 60 * 1000, max: 30, key: (req) => `file|${req.userId}`,
});

api.post('/chats/:id/files', chatFileLimit, (req, _res, next) => {
    // Membership first: a stranger's upload never reaches the disk.
    requireMembership(Number(req.params.id), req.userId);
    next();
}, chatFileUpload, handleAsync(async (req, res) => {
    if (!req.file) {
        throw new ApiError(400, 'file is required');
    }
    const chatId = Number(req.params.id);
    // Encryption is there in the chats of two (and of one, Saved Messages).
    const isEncrypted = req.query.encrypted === '1';
    if (isEncrypted && !isDirectChat(chatId)) {
        throw new ApiError(400, 'Group chats are not encrypted');
    }
    requireEncryption(chatId, isEncrypted);
    const caption = readCaption(req, isEncrypted);
    const dir = path.join(CHAT_FILES_DIR, String(chatId));
    const file = isEncrypted
        ? await saveEncryptedFile(req.file.buffer, dir)
        : await savePicture(req.file.buffer, req.file.mimetype, dir);
    const message = addMessage(chatId, req.userId, caption, {
        file, encrypted: isEncrypted,
    });
    deliver(message);
    res.json(message);
}));

// Pictures of a chat are only for its members.
api.get('/chats/:id/files/:name', (req, res) => {
    const chatId = Number(req.params.id);
    requireMembership(chatId, req.userId);
    if (!CHAT_FILE_NAME.test(req.params.name)) {
        throw new ApiError(404, 'Not found');
    }
    res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
    res.sendFile(path.join(CHAT_FILES_DIR, String(chatId), req.params.name), (error) => {
        if (error && !res.headersSent) {
            res.status(404).json({ reason: 'Not found' });
        }
    });
});

api.post('/chats/token/:id', (req, res) => {
    const chatId = Number(req.params.id);
    requireMembership(chatId, req.userId);
    res.json({ token: issueSocketToken(req.userId, chatId) });
});

api.use((_req, res) => {
    res.status(404).json({ reason: 'Not found' });
});

// eslint-disable-next-line no-unused-vars, @typescript-eslint/no-unused-vars
api.use((error, _req, res, _next) => {
    if (error instanceof UnreadableImageError) {
        res.status(400).json({ reason: error.message });
        return;
    }
    if (error instanceof ApiError || error instanceof multer.MulterError) {
        res.status(error.status ?? 400).json({ reason: error.message });
        return;
    }
    if (error.type === 'entity.parse.failed') {
        res.status(400).json({ reason: 'Invalid JSON' });
        return;
    }
    // eslint-disable-next-line no-console
    console.error(error);
    res.status(500).json({ reason: 'Internal server error' });
});

export default api;
