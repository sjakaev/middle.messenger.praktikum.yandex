import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const DATA_DIR = process.env.DATA_DIR || path.join(process.cwd(), 'data');
export const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
// Pictures sent in chats, one folder per chat: deleting a chat deletes its folder.
export const CHAT_FILES_DIR = path.join(DATA_DIR, 'chat-files');

fs.mkdirSync(UPLOADS_DIR, { recursive: true });
fs.mkdirSync(CHAT_FILES_DIR, { recursive: true });

const db = new DatabaseSync(path.join(DATA_DIR, 'messenger.db'));

db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        first_name TEXT,
        second_name TEXT,
        display_name TEXT,
        login TEXT NOT NULL UNIQUE,
        email TEXT UNIQUE,
        phone TEXT,
        avatar TEXT,
        password_hash TEXT NOT NULL,
        gender TEXT CHECK (gender IN ('male', 'female'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
        token TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        expires_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS chats (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        avatar TEXT,
        created_by INTEGER NOT NULL REFERENCES users(id),
        is_direct INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS chat_users (
        chat_id INTEGER NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        role TEXT NOT NULL DEFAULT 'regular',
        last_read_id INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (chat_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        chat_id INTEGER NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id),
        content TEXT NOT NULL,
        time TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS messages_chat_idx ON messages (chat_id, id);

    CREATE TABLE IF NOT EXISTS push_subscriptions (
        endpoint TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        p256dh TEXT NOT NULL,
        auth TEXT NOT NULL
    );
`);

// Registration needs only login and password now: older databases still have
// NOT NULL on the profile columns, so rebuild the users table without it.
const emailColumn = db.prepare('PRAGMA table_info(users)').all()
    .find((column) => column.name === 'email');
if (emailColumn.notnull) {
    db.exec(`
        PRAGMA foreign_keys = OFF;
        BEGIN;
        CREATE TABLE users_new (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            first_name TEXT,
            second_name TEXT,
            display_name TEXT,
            login TEXT NOT NULL UNIQUE,
            email TEXT UNIQUE,
            phone TEXT,
            avatar TEXT,
            password_hash TEXT NOT NULL
        );
        INSERT INTO users_new
            SELECT id, first_name, second_name, display_name, login, email, phone, avatar,
                password_hash
            FROM users;
        DROP TABLE users;
        ALTER TABLE users_new RENAME TO users;
        COMMIT;
        PRAGMA foreign_keys = ON;
    `);
}

// Gender is optional and only picks the pool for the generated avatar.
const hasGender = db.prepare('PRAGMA table_info(users)').all()
    .some((column) => column.name === 'gender');
if (!hasGender) {
    db.exec(`
        ALTER TABLE users ADD COLUMN gender TEXT CHECK (gender IN ('male', 'female'));
        -- Users registered before generated avatars get one of the 4 neutral ones.
        UPDATE users SET avatar = '/default/neutral-' || (abs(random()) % 4 + 1) || '.jpg'
        WHERE avatar IS NULL;
    `);
}

// A direct chat is a chat of exactly two friends; it is how contacts are stored.
const hasDirectFlag = db.prepare('PRAGMA table_info(chats)').all()
    .some((column) => column.name === 'is_direct');
if (!hasDirectFlag) {
    db.exec('ALTER TABLE chats ADD COLUMN is_direct INTEGER NOT NULL DEFAULT 0');
}

// Session tokens used to be stored as they are; now only their SHA-256 hash is.
// user_version marks the databases that are already converted.
if (db.prepare('PRAGMA user_version').get().user_version < 1) {
    const rehash = db.prepare('UPDATE sessions SET token = ? WHERE token = ?');
    db.exec('BEGIN');
    db.prepare('SELECT token FROM sessions').all().forEach(({ token }) => {
        rehash.run(crypto.createHash('sha256').update(token).digest('hex'), token);
    });
    db.exec('PRAGMA user_version = 1; COMMIT');
}

// A message may carry a picture: the name of its file in the chat's folder.
const hasMessageFile = db.prepare('PRAGMA table_info(messages)').all()
    .some((column) => column.name === 'file');
if (!hasMessageFile) {
    db.exec('ALTER TABLE messages ADD COLUMN file TEXT');
}

// Saved Messages: a chat of one, where a user keeps things for themselves.
const hasSavedFlag = db.prepare('PRAGMA table_info(chats)').all()
    .some((column) => column.name === 'is_saved');
if (!hasSavedFlag) {
    db.exec('ALTER TABLE chats ADD COLUMN is_saved INTEGER NOT NULL DEFAULT 0');
}

// End-to-end encryption. The browser turns the password into two keys: one
// signs in (the server keeps only its scrypt hash), the other wraps the user's
// private key, which the server stores but cannot open. kdf_salt is the salt of
// that step; auth_version 1 marks accounts that still sign in with the password
// itself and move over on their next sign-in.
const userColumns = db.prepare('PRAGMA table_info(users)').all().map((column) => column.name);
if (!userColumns.includes('kdf_salt')) {
    db.exec(`
        ALTER TABLE users ADD COLUMN kdf_salt TEXT;
        ALTER TABLE users ADD COLUMN auth_version INTEGER NOT NULL DEFAULT 1;
        ALTER TABLE users ADD COLUMN public_key TEXT;
        ALTER TABLE users ADD COLUMN encrypted_private_key TEXT;
        ALTER TABLE messages ADD COLUMN encrypted INTEGER NOT NULL DEFAULT 0;
        UPDATE users SET kdf_salt = lower(hex(randomblob(16)));
    `);
}

const hasEditedAt = db.prepare('PRAGMA table_info(messages)').all()
    .some((column) => column.name === 'edited_at');
if (!hasEditedAt) {
    db.exec('ALTER TABLE messages ADD COLUMN edited_at TEXT');
}

// A message deleted "for me" stays for the others and is hidden from one user.
// visible_messages is what each member of a chat (viewer_id) gets to see.
db.exec(`
    CREATE TABLE IF NOT EXISTS hidden_messages (
        message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        PRIMARY KEY (message_id, user_id)
    );

    CREATE VIEW IF NOT EXISTS visible_messages AS
        SELECT m.*, cu.user_id AS viewer_id
        FROM messages m JOIN chat_users cu ON cu.chat_id = m.chat_id
        WHERE NOT EXISTS (
            SELECT 1 FROM hidden_messages h
            WHERE h.message_id = m.id AND h.user_id = cu.user_id
        );
`);

// Lookups by user: their chats, their sessions, their push subscriptions.
// Everybody has one Saved Messages chat at most.
db.exec(`
    CREATE INDEX IF NOT EXISTS chat_users_user_idx ON chat_users (user_id);
    CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions (user_id);
    CREATE INDEX IF NOT EXISTS push_subscriptions_user_idx ON push_subscriptions (user_id);
    CREATE UNIQUE INDEX IF NOT EXISTS chats_saved_idx ON chats (created_by) WHERE is_saved = 1;
`);

export default db;
