import crypto from 'node:crypto';
import { WebSocketServer } from 'ws';
import db from './db.js';

const TOKEN_TTL_MS = 60 * 1000;
const OLD_MESSAGES_LIMIT = 20;
const MAX_MESSAGE_LENGTH = 4000;
const SOCKET_PATH = /^\/ws\/chats\/(\d+)\/(\d+)\/([a-f0-9]+)$/;

const socketTokens = new Map();
const chatSockets = new Map();

export function issueSocketToken(userId, chatId) {
    const token = crypto.randomBytes(24).toString('hex');
    socketTokens.set(token, { userId, chatId, expiresAt: Date.now() + TOKEN_TTL_MS });
    setTimeout(() => socketTokens.delete(token), TOKEN_TTL_MS).unref();
    return token;
}

export function closeChatSockets(chatId, userId) {
    chatSockets.get(chatId)?.forEach((socket) => {
        if (userId === undefined || socket.userId === userId) {
            socket.close(1000, 'Removed from chat');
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

function sendOldMessages(socket, offset) {
    const messages = db.prepare(`
        SELECT id, chat_id, user_id, content, time, 'message' AS type
        FROM messages WHERE chat_id = ? ORDER BY id DESC LIMIT ? OFFSET ?
    `).all(socket.chatId, OLD_MESSAGES_LIMIT, Number(offset) || 0);
    if (messages.length) {
        markRead.run(messages[0].id, socket.chatId, socket.userId);
    }
    socket.send(JSON.stringify(messages));
}

function broadcastMessage(socket, content) {
    const text = String(content ?? '').trim().slice(0, MAX_MESSAGE_LENGTH);
    if (!text) {
        return;
    }
    const time = new Date().toISOString();
    const { lastInsertRowid } = db
        .prepare('INSERT INTO messages (chat_id, user_id, content, time) VALUES (?, ?, ?, ?)')
        .run(socket.chatId, socket.userId, text, time);
    const message = JSON.stringify({
        id: Number(lastInsertRowid),
        chat_id: socket.chatId,
        user_id: socket.userId,
        content: text,
        time,
        type: 'message',
    });
    chatSockets.get(socket.chatId)?.forEach((client) => {
        client.send(message);
        markRead.run(lastInsertRowid, client.chatId, client.userId);
    });
}

function handleMessage(socket, raw) {
    let data;
    try {
        data = JSON.parse(raw);
    } catch {
        socket.send(JSON.stringify({ type: 'error', content: 'Wrong message format' }));
        return;
    }

    if (data.type === 'message') {
        broadcastMessage(socket, data.content);
    } else if (data.type === 'get old') {
        sendOldMessages(socket, data.content);
    } else if (data.type === 'ping') {
        socket.send(JSON.stringify({ type: 'pong' }));
    }
}

export function attachWebSocketServer(server) {
    const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });

    server.on('upgrade', (req, rawSocket, head) => {
        const payload = consumeToken(req.url);
        if (!payload) {
            rawSocket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
            rawSocket.destroy();
            return;
        }

        wss.handleUpgrade(req, rawSocket, head, (socket) => {
            Object.assign(socket, { userId: payload.userId, chatId: payload.chatId });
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
