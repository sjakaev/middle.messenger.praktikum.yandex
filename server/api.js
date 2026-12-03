import crypto from 'node:crypto';
import express from 'express';
import multer from 'multer';
import db, { UPLOADS_DIR } from './db.js';
import {
    hashPassword, verifyPassword, getSessionUserId, startSession, endSession, requireAuth,
} from './auth.js';
import { issueSocketToken, closeChatSockets } from './ws.js';

const USER_FIELDS = 'id, first_name, second_name, display_name, login, email, phone, avatar';
const IMAGE_EXTENSIONS = {
    'image/png': '.png',
    'image/jpeg': '.jpg',
    'image/gif': '.gif',
    'image/webp': '.webp',
};

const PATTERNS = {
    first_name: /^[A-ZА-ЯЁ][a-zа-яёA-ZА-ЯЁ-]*$/,
    second_name: /^[A-ZА-ЯЁ][a-zа-яёA-ZА-ЯЁ-]*$/,
    login: /^(?=.*[A-Za-z])[A-Za-z0-9_-]{3,20}$/,
    email: /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]+$/,
    phone: /^\+?\d{10,15}$/,
    password: /^(?=.*[A-Z])(?=.*\d).{8,40}$/,
};

class ApiError extends Error {
    constructor(status, reason) {
        super(reason);
        this.status = status;
    }
}

function validate(body, fields) {
    fields.forEach((field) => {
        const value = body?.[field];
        if (typeof value !== 'string' || !PATTERNS[field].test(value)) {
            throw new ApiError(400, `${field} is not valid`);
        }
    });
}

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

function toUserIds(users) {
    if (!Array.isArray(users) || !users.length) {
        throw new ApiError(400, 'users is not valid');
    }
    return users.map(Number);
}

const upload = multer({
    storage: multer.diskStorage({
        destination: UPLOADS_DIR,
        filename: (_req, file, callback) => {
            const name = crypto.randomBytes(16).toString('hex');
            callback(null, `${name}${IMAGE_EXTENSIONS[file.mimetype]}`);
        },
    }),
    limits: { fileSize: 5 * 1024 * 1024 },
    fileFilter: (_req, file, callback) => {
        if (IMAGE_EXTENSIONS[file.mimetype]) {
            callback(null, true);
        } else {
            callback(new ApiError(400, 'Only png, jpeg, gif and webp images are allowed'));
        }
    },
}).single('avatar');

function requireFile(req) {
    if (!req.file) {
        throw new ApiError(400, 'avatar is required');
    }
    return `/${req.file.filename}`;
}

const api = express.Router();

api.use(express.json());

api.use('/resources', express.static(UPLOADS_DIR, {
    setHeaders: (res) => res.setHeader('X-Content-Type-Options', 'nosniff'),
}));

// --- auth ---

api.post('/auth/signup', (req, res) => {
    validate(req.body, ['first_name', 'second_name', 'login', 'email', 'phone', 'password']);
    const {
        first_name: firstName, second_name: secondName, login, email, phone, password,
    } = req.body;

    try {
        const { lastInsertRowid } = db.prepare(`
            INSERT INTO users (first_name, second_name, login, email, phone, password_hash)
            VALUES (?, ?, ?, ?, ?, ?)
        `).run(firstName, secondName, login, email, phone, hashPassword(password));
        const id = Number(lastInsertRowid);
        startSession(req, res, id);
        res.json({ id });
    } catch (error) {
        rethrowUniqueViolation(error);
    }
});

api.post('/auth/signin', (req, res) => {
    if (getSessionUserId(req)) {
        throw new ApiError(400, 'User already in system');
    }
    const { login, password } = req.body ?? {};
    const user = db.prepare('SELECT id, password_hash FROM users WHERE login = ?')
        .get(String(login));
    if (!user || !verifyPassword(String(password), user.password_hash)) {
        throw new ApiError(401, 'Login or password is incorrect');
    }
    startSession(req, res, user.id);
    res.json('OK');
});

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
    validate(req.body, ['first_name', 'second_name', 'login', 'email', 'phone']);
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
            firstName,
            secondName,
            String(displayName ?? '').slice(0, 40),
            login,
            email,
            phone,
            req.userId,
        );
    } catch (error) {
        rethrowUniqueViolation(error);
    }
    res.json(getUser(req.userId));
});

api.put('/user/profile/avatar', upload, (req, res) => {
    db.prepare('UPDATE users SET avatar = ? WHERE id = ?').run(requireFile(req), req.userId);
    res.json(getUser(req.userId));
});

api.put('/user/password', (req, res) => {
    const { oldPassword, newPassword } = req.body ?? {};
    const user = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.userId);
    if (!verifyPassword(String(oldPassword), user.password_hash)) {
        throw new ApiError(400, 'Password is incorrect');
    }
    validate({ password: newPassword }, ['password']);
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?')
        .run(hashPassword(newPassword), req.userId);
    res.json('OK');
});

api.post('/user/search', (req, res) => {
    const login = String(req.body?.login ?? '').replace(/[%_\\]/g, '\\$&');
    const users = db
        .prepare(`SELECT ${USER_FIELDS} FROM users WHERE login LIKE ? ESCAPE '\\' LIMIT 10`)
        .all(`${login}%`);
    res.json(users);
});

// --- chats ---

api.get('/chats', (req, res) => {
    const rows = db.prepare(`
        SELECT c.id, c.title, c.avatar, c.created_by,
            (SELECT COUNT(*) FROM messages m
             WHERE m.chat_id = c.id AND m.id > cu.last_read_id AND m.user_id != cu.user_id
            ) AS unread_count,
            lm.content AS lm_content, lm.time AS lm_time,
            u.first_name, u.second_name, u.avatar AS user_avatar, u.email, u.login, u.phone
        FROM chat_users cu
        JOIN chats c ON c.id = cu.chat_id
        LEFT JOIN messages lm
            ON lm.id = (SELECT MAX(id) FROM messages WHERE chat_id = c.id)
        LEFT JOIN users u ON u.id = lm.user_id
        WHERE cu.user_id = ? AND c.title LIKE ? ESCAPE '\\'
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
                first_name: row.first_name,
                second_name: row.second_name,
                avatar: row.user_avatar,
                email: row.email,
                login: row.login,
                phone: row.phone,
            },
            time: row.lm_time,
            content: row.lm_content,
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
    closeChatSockets(chatId);
    res.json({ userId: req.userId, result: chat });
});

api.get('/chats/:id/users', (req, res) => {
    const chatId = Number(req.params.id);
    requireMembership(chatId, req.userId);
    const users = db.prepare(`
        SELECT u.id, u.first_name, u.second_name, u.display_name, u.login, u.avatar, cu.role
        FROM chat_users cu JOIN users u ON u.id = cu.user_id
        WHERE cu.chat_id = ?
        ORDER BY cu.role, u.id
    `).all(chatId);
    res.json(users);
});

api.put('/chats/users', (req, res) => {
    const chatId = Number(req.body?.chatId);
    requireMembership(chatId, req.userId);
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

api.put('/chats/avatar', upload, (req, res) => {
    const chatId = Number(req.body?.chatId);
    requireMembership(chatId, req.userId);
    db.prepare('UPDATE chats SET avatar = ? WHERE id = ?').run(requireFile(req), chatId);
    const chat = db.prepare('SELECT id, title, avatar, created_by FROM chats WHERE id = ?')
        .get(chatId);
    res.json(chat);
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
