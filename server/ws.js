import crypto from 'node:crypto';
import { WebSocketServer } from 'ws';
import db from './db.js';
import {
    addMessage, getMessages, getMessagesBefore, getStubReply,
} from './friends.js';
import { notifyAboutMessage } from './push.js';

const TOKEN_TTL_MS = 60 * 1000;
const OLD_MESSAGES_LIMIT = 20;
const MAX_MESSAGE_LENGTH = 4000;
// An encrypted message is base64 of the IV and the ciphertext: 4000 characters
// of text take at most 16000 bytes, a third more in base64.
export const ENCRYPTED_CONTENT = /^[A-Za-z0-9+/]+={0,2}$/;
export const MAX_ENCRYPTED_LENGTH = 24000;
const STUB_REPLY_DELAY_MS = 1500;
const SOCKET_PATH = /^\/ws\/chats\/(\d+)\/(\d+)\/([a-f0-9]+)$/;
// A socket may send this many events in a window; the rest is dropped.
const EVENT_LIMIT = { max: 30, windowMs: 10 * 1000 };
// Sockets that do not answer a ping in this time are cut off.
const HEARTBEAT_MS = 30 * 1000;

const socketTokens = new Map();
const chatSockets = new Map();

export function issueSocketToken(userId, chatId) {
    const token = crypto.randomBytes(24).toString('hex');
    socketTokens.set(token, { userId, chatId, expiresAt: Date.now() + TOKEN_TTL_MS });
    setTimeout(() => socketTokens.delete(token), TOKEN_TTL_MS).unref();
    return token;
}

// The reason tells the client why: it then leaves the chat on its own.
export function closeChatSockets(chatId, userId, reason = 'Removed from chat') {
    chatSockets.get(chatId)?.forEach((socket) => {
        if (userId === undefined || socket.userId === userId) {
            socket.close(1000, reason);
        }
    });
}

// Something in the chat changed (its name, a message): everybody in it learns,
// or only one user, on all their devices.
export function notifyChat(chatId, event, userId) {
    const payload = JSON.stringify(event);
    chatSockets.get(chatId)?.forEach((socket) => {
        if (userId === undefined || socket.userId === userId) {
            socket.send(payload);
        }
    });
}

function consumeToken(url) {
    const match = SOCKET_PATH.exec(url ?? '');
    if (!match) {
        return null;
    }
    const [, userId, chatId, token] = match;
    const payload = socketTokens.get(token);
    socketTokens.delete(token);
    const isValid = payload
        && payload.expiresAt > Date.now()
        && payload.userId === Number(userId)
        && payload.chatId === Number(chatId);
    return isValid ? payload : null;
}

const markRead = db.prepare(`
    UPDATE chat_users SET last_read_id = MAX(last_read_id, ?) WHERE chat_id = ? AND user_id = ?
`);

// Read receipts: a message of mine is read once anybody else in the chat has
// read up to it, so one number per chat and reader is enough.
const othersReadUpTo = db.prepare(`
    SELECT COALESCE(MAX(last_read_id), 0) AS id FROM chat_users WHERE chat_id = ? AND user_id != ?
`);

const sendReadState = (client) => {
    const { id } = othersReadUpTo.get(client.chatId, client.userId);
    client.send(JSON.stringify({ type: 'read', last_read_id: id }));
};

// Everybody with the chat open learns how far the others have read.
function broadcastReadState(chatId) {
    chatSockets.get(chatId)?.forEach(sendReadState);
}

function sendOldMessages(socket, offset) {
    const messages = getMessages(
        socket.chatId,
        socket.userId,
        OLD_MESSAGES_LIMIT,
        Number(offset) || 0,
    );
    if (messages.length) {
        markRead.run(messages[0].id, socket.chatId, socket.userId);
    }
    socket.send(JSON.stringify(messages));
    // Opening a chat reads it: the others see their messages turn read.
    broadcastReadState(socket.chatId);
}

// Scrolling up: the page before the oldest message the client has. The answer
// is marked, so the client can tell it from the first page.
function sendOlderMessages(socket, beforeId) {
    const id = Number(beforeId);
    if (!Number.isInteger(id) || id < 1) {
        return;
    }
    const messages = getMessagesBefore(
        socket.chatId,
        socket.userId,
        id,
        OLD_MESSAGES_LIMIT,
    );
    socket.send(JSON.stringify({ type: 'older', before: id, messages }));
}

export function deliver(message) {
    const clients = [...(chatSockets.get(message.chat_id) ?? [])];
    clients.forEach((client) => {
        client.send(JSON.stringify(message));
        markRead.run(message.id, client.chatId, client.userId);
    });
    broadcastReadState(message.chat_id);
    notifyAboutMessage(message, new Set(clients.map((client) => client.userId)));
}

// What can be checked of a message the server cannot read: its form and size.
export function readContent(data) {
    const raw = String(data.content ?? '');
    if (data.encrypted !== true) {
        return raw.trim().slice(0, MAX_MESSAGE_LENGTH);
    }
    return ENCRYPTED_CONTENT.test(raw) && raw.length <= MAX_ENCRYPTED_LENGTH ? raw : '';
}

// A message to the chat, over the socket or as a request; null if there is nothing in it.
export function postMessage(chatId, userId, data) {
    const content = readContent(data);
    if (!content) {
        return null;
    }
    const message = addMessage(chatId, userId, content, { encrypted: data.encrypted === true });
    deliver(message);

    const stubReply = getStubReply(chatId, userId);
    if (stubReply) {
        // The demo contact reads the message, then starts typing.
        setTimeout(() => {
            markRead.run(message.id, chatId, stubReply.userId);
            broadcastReadState(chatId);
            notifyChat(chatId, { type: 'typing', user_id: stubReply.userId });
        }, STUB_REPLY_DELAY_MS / 3);
        setTimeout(() => {
            deliver(addMessage(chatId, stubReply.userId, stubReply.content));
        }, STUB_REPLY_DELAY_MS);
    }
    return message;
}

// Tells the other participants that this user is typing; nothing is stored.
function broadcastTyping(socket) {
    const user = db.prepare('SELECT login, display_name FROM users WHERE id = ?')
        .get(socket.userId);
    const event = JSON.stringify({ type: 'typing', user_id: socket.userId, user });
    chatSockets.get(socket.chatId)?.forEach((client) => {
        if (client.userId !== socket.userId) {
            client.send(event);
        }
    });
}

function isFlooding(socket) {
    const now = Date.now();
    const events = socket.events?.resetAt > now
        ? socket.events
        : { count: 0, resetAt: now + EVENT_LIMIT.windowMs };
    events.count += 1;
    Object.assign(socket, { events });
    return events.count > EVENT_LIMIT.max;
}

function handleMessage(socket, raw) {
    if (isFlooding(socket)) {
        return;
    }
    let data;
    try {
        data = JSON.parse(raw);
    } catch {
        socket.send(JSON.stringify({ type: 'error', content: 'Wrong message format' }));
        return;
    }

    if (data.type === 'message') {
        postMessage(socket.chatId, socket.userId, data);
    } else if (data.type === 'get old') {
        sendOldMessages(socket, data.content);
    } else if (data.type === 'get older') {
        sendOlderMessages(socket, data.content);
    } else if (data.type === 'typing') {
        broadcastTyping(socket);
    } else if (data.type === 'ping') {
        socket.send(JSON.stringify({ type: 'pong' }));
    }
}

export function attachWebSocketServer(server) {
    const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });

    // Connections that broke without a goodbye would otherwise stay forever.
    setInterval(() => {
        wss.clients.forEach((socket) => {
            if (socket.isAlive === false) {
                socket.terminate();
                return;
            }
            Object.assign(socket, { isAlive: false });
            socket.ping();
        });
    }, HEARTBEAT_MS).unref();

    server.on('upgrade', (req, rawSocket, head) => {
        const payload = consumeToken(req.url);
        if (!payload) {
            rawSocket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
            rawSocket.destroy();
            return;
        }

        wss.handleUpgrade(req, rawSocket, head, (socket) => {
            Object.assign(socket, {
                userId: payload.userId, chatId: payload.chatId, isAlive: true,
            });
            socket.on('pong', () => Object.assign(socket, { isAlive: true }));
            const { chatId } = payload;
            if (!chatSockets.has(chatId)) {
                chatSockets.set(chatId, new Set());
            }
            chatSockets.get(chatId).add(socket);

            socket.on('message', (raw) => handleMessage(socket, raw));
            socket.on('close', () => {
                chatSockets.get(chatId)?.delete(socket);
                if (!chatSockets.get(chatId)?.size) {
                    chatSockets.delete(chatId);
                }
            });
            // eslint-disable-next-line no-console
            socket.on('error', console.error);
        });
    });
}
