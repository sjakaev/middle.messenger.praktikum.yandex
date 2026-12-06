import fs from 'node:fs';
import path from 'node:path';
import { generateVAPIDKeys, sendNotification, setVapidDetails } from 'web-push';
import db, { DATA_DIR } from './db.js';

// Web Push: notifications about new messages for people who are not in the chat.
const KEYS_FILE = path.join(DATA_DIR, 'vapid.json');
const SUBJECT = process.env.PUSH_SUBJECT || 'https://chat.llllllllllllllllllll.online';
const TTL_SECONDS = 60 * 60;
const MAX_BODY_LENGTH = 120;

// The key pair identifies this server to the push services. It is created once
// and kept with the data, otherwise every restart would break all subscriptions.
function loadKeys() {
    if (fs.existsSync(KEYS_FILE)) {
        return JSON.parse(fs.readFileSync(KEYS_FILE, 'utf8'));
    }
    const keys = generateVAPIDKeys();
    fs.writeFileSync(KEYS_FILE, JSON.stringify(keys), { mode: 0o600 });
    return keys;
}

const keys = loadKeys();
setVapidDetails(SUBJECT, keys.publicKey, keys.privateKey);

export const PUBLIC_KEY = keys.publicKey;

export function saveSubscription(userId, subscription) {
    db.prepare(`
        INSERT INTO push_subscriptions (endpoint, user_id, p256dh, auth) VALUES (?, ?, ?, ?)
        ON CONFLICT (endpoint) DO UPDATE
        SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth
    `).run(subscription.endpoint, userId, subscription.keys.p256dh, subscription.keys.auth);
}

export function removeSubscription(endpoint) {
    db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').run(endpoint);
}

const describe = (message) => {
    // The server cannot read an encrypted message, so neither can the notification.
    if (message.encrypted) {
        return message.file ? '[photo]' : 'New message';
    }
    const text = message.content.replace(/:smile-\d{1,2}:/g, '[smiley]');
    return (message.file ? `[photo] ${text}`.trim() : text).slice(0, MAX_BODY_LENGTH);
};

// Notifies the members of the chat who do not have it open right now.
export function notifyAboutMessage(message, connectedUserIds) {
    const chat = db.prepare('SELECT title, is_direct FROM chats WHERE id = ?').get(message.chat_id);
    const sender = message.user.display_name || message.user.login;
    const payload = JSON.stringify({
        title: chat.is_direct ? sender : `${chat.title}: ${sender}`,
        body: describe(message),
        tag: `chat-${message.chat_id}`,
    });

    const subscriptions = db.prepare(`
        SELECT s.endpoint, s.p256dh, s.auth, s.user_id
        FROM push_subscriptions s
        JOIN chat_users cu ON cu.user_id = s.user_id AND cu.chat_id = ?
        WHERE s.user_id != ?
    `).all(message.chat_id, message.user_id);

    subscriptions
        .filter((subscription) => !connectedUserIds.has(subscription.user_id))
        .forEach(({ endpoint, p256dh, auth }) => {
            const subscription = { endpoint, keys: { p256dh, auth } };
            sendNotification(subscription, payload, { TTL: TTL_SECONDS })
                .catch((error) => {
                    // 404 and 410: the browser dropped this subscription for good.
                    if (error.statusCode === 404 || error.statusCode === 410) {
                        removeSubscription(endpoint);
                    } else {
                        // eslint-disable-next-line no-console
                        console.error('Push failed:', error.statusCode ?? error.message);
                    }
                });
        });
}
