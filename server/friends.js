import crypto from 'node:crypto';
import db from './db.js';
import { hashPassword } from './auth.js';

// Demo contacts every user gets, so the contact list is never empty.
const STUBS = [
    {
        login: 'demo-cat',
        displayName: 'Cat (demo)',
        avatar: '/default/neutral-1.jpg',
        welcome: 'Meow! I am a demo contact. Write me something.',
        reply: 'Meow. I am only a stub and cannot really answer yet.',
    },
    {
        login: 'demo-bag',
        displayName: 'Bag Guy (demo)',
        avatar: '/default/neutral-4.jpg',
        welcome: 'Hi! I am a demo contact too. Add real friends by their login.',
        reply: 'I am a stub with a bag on my head, a real answer will not come.',
    },
];

const stubReplies = new Map();

// Every message carries its author, so clients can show a name and an avatar.
// Read by a user, so without those they have deleted for themselves.
const MESSAGE_QUERY = `
    SELECT m.id, m.chat_id, m.user_id, m.content, m.file, m.encrypted, m.time, m.edited_at,
        u.login, u.display_name, u.avatar
    FROM visible_messages m JOIN users u ON u.id = m.user_id
    WHERE m.viewer_id = ? AND m.chat_id = ?
`;

const toMessage = (row) => ({
    id: row.id,
    chat_id: row.chat_id,
    user_id: row.user_id,
    content: row.content,
    file: row.file ?? null,
    // Encrypted in the browser: content (and the file) only the chat can open.
    encrypted: Boolean(row.encrypted),
    time: row.time,
    edited_at: row.edited_at ?? null,
    type: 'message',
    user: { login: row.login, display_name: row.display_name, avatar: row.avatar },
});

export function getMessages(chatId, userId, limit, offset) {
    return db
        .prepare(`${MESSAGE_QUERY} ORDER BY m.id DESC LIMIT ? OFFSET ?`)
        .all(userId, chatId, limit, offset)
        .map(toMessage);
}

// The page of messages older than a known one.
export function getMessagesBefore(chatId, userId, beforeId, limit) {
    return db
        .prepare(`${MESSAGE_QUERY} AND m.id < ? ORDER BY m.id DESC LIMIT ?`)
        .all(userId, chatId, beforeId, limit)
        .map(toMessage);
}

export function getMessage(chatId, userId, id) {
    const row = db.prepare(`${MESSAGE_QUERY} AND m.id = ?`).get(userId, chatId, id);
    return row ? toMessage(row) : null;
}

export function addMessage(chatId, userId, content, { file = null, encrypted = false } = {}) {
    const { lastInsertRowid } = db
        .prepare(`
            INSERT INTO messages (chat_id, user_id, content, file, encrypted, time)
            VALUES (?, ?, ?, ?, ?, ?)
        `)
        .run(chatId, userId, content, file, Number(encrypted), new Date().toISOString());
    return getMessage(chatId, userId, lastInsertRowid);
}

export function editMessage(message, content, encrypted) {
    db.prepare('UPDATE messages SET content = ?, encrypted = ?, edited_at = ? WHERE id = ?')
        .run(content, Number(encrypted), new Date().toISOString(), message.id);
    return getMessage(message.chat_id, message.user_id, message.id);
}

export function deleteMessage(id) {
    db.prepare('DELETE FROM messages WHERE id = ?').run(id);
}

// "Delete for me": the others keep the message.
export function hideMessage(id, userId) {
    db.prepare('INSERT OR IGNORE INTO hidden_messages (message_id, user_id) VALUES (?, ?)')
        .run(id, userId);
}

export function findDirectChatId(userId, friendId) {
    return db.prepare(`
        SELECT c.id FROM chats c
        JOIN chat_users a ON a.chat_id = c.id AND a.user_id = ?
        JOIN chat_users b ON b.chat_id = c.id AND b.user_id = ?
        WHERE c.is_direct = 1 AND c.is_saved = 0
    `).get(userId, friendId)?.id;
}

export function ensureDirectChat(userId, friendId) {
    const existing = findDirectChatId(userId, friendId);
    if (existing) {
        return { chatId: existing, created: false };
    }
    const { lastInsertRowid } = db
        .prepare("INSERT INTO chats (title, created_by, is_direct) VALUES ('', ?, 1)")
        .run(userId);
    const chatId = Number(lastInsertRowid);
    const addMember = db.prepare('INSERT INTO chat_users (chat_id, user_id) VALUES (?, ?)');
    addMember.run(chatId, userId);
    addMember.run(chatId, friendId);
    return { chatId, created: true };
}

// Saved Messages: a chat with nobody but its owner. It counts as direct, so
// like a chat with a friend it cannot be renamed, joined or left.
export function ensureSavedChat(userId) {
    if (db.prepare('SELECT 1 FROM chats WHERE is_saved = 1 AND created_by = ?').get(userId)) {
        return;
    }
    const { lastInsertRowid } = db
        .prepare("INSERT INTO chats (title, created_by, is_direct, is_saved) VALUES ('', ?, 1, 1)")
        .run(userId);
    db.prepare('INSERT INTO chat_users (chat_id, user_id) VALUES (?, ?)')
        .run(Number(lastInsertRowid), userId);
}

// A direct chat where everybody has a key: nothing unencrypted belongs there.
export function isEncryptedChat(chatId) {
    return Boolean(db.prepare(`
        SELECT 1 FROM chats c WHERE c.id = ? AND c.is_direct = 1 AND NOT EXISTS (
            SELECT 1 FROM chat_users cu JOIN users u ON u.id = cu.user_id
            WHERE cu.chat_id = c.id AND u.public_key IS NULL
        )
    `).get(chatId));
}

export function isDirectChat(chatId) {
    return Boolean(db.prepare('SELECT is_direct FROM chats WHERE id = ?').get(chatId)?.is_direct);
}

export function befriendStubs(userId) {
    stubReplies.forEach((_reply, stubId) => {
        const stub = STUBS.find((item) => item.id === stubId);
        const { chatId, created } = ensureDirectChat(stubId, userId);
        if (created) {
            addMessage(chatId, stubId, stub.welcome);
        }
    });
}

// The canned answer of a demo contact, if the chat is a direct chat with one.
export function getStubReply(chatId, senderId) {
    if (!isDirectChat(chatId)) {
        return null;
    }
    const stub = db
        .prepare('SELECT user_id FROM chat_users WHERE chat_id = ? AND user_id != ?')
        .get(chatId, senderId);
    const content = stubReplies.get(stub?.user_id);
    return content ? { userId: stub.user_id, content } : null;
}

async function seedStubs() {
    // A random password nobody knows: the demo contacts cannot be signed in to.
    const passwordHash = await hashPassword(crypto.randomBytes(32).toString('hex'));
    STUBS.forEach((stub) => {
        db.prepare(`
            INSERT OR IGNORE INTO users (login, display_name, avatar, password_hash)
            VALUES (?, ?, ?, ?)
        `).run(
            stub.login,
            stub.displayName,
            stub.avatar,
            passwordHash,
        );
        // eslint-disable-next-line no-param-reassign
        stub.id = db.prepare('SELECT id FROM users WHERE login = ?').get(stub.login).id;
        stubReplies.set(stub.id, stub.reply);
    });

    db.prepare('SELECT id FROM users').all()
        .filter(({ id }) => !stubReplies.has(id))
        .forEach(({ id }) => {
            befriendStubs(id);
            ensureSavedChat(id);
        });
}

await seedStubs();
