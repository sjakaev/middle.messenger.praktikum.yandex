import Router from '../../core/Router.ts';
import './MessageSendForm/messageSendForm.scss';
import './ChatList/chatList.scss';
import './ChatWindowHeader/chatWindowHeader.scss';
import './ChatWindowBody/chatWindowBody.scss';
import chatApi from '../../api/chatApi.ts';
import authApi from '../../api/authApi.ts';
import friendsApi from '../../api/friendsApi.ts';
import { describeSmileys } from '../../utils/smileys.ts';
import { isInstalled } from '../../utils/install.ts';
import { playIncomingSound } from '../../utils/sound.ts';
import { askText, showError, showPhoto } from '../../components/dialog/dialog.ts';
import {
    MAX_SOURCE_BYTES, detectImageType, isSendableImage, prepareImage,
} from '../../utils/images.ts';
import {
    decryptBytes, decryptText, deriveChatKey, encryptBytes, encryptText,
} from '../../utils/e2e.ts';
import { StoredKeys, loadKeys } from '../../utils/keyStore.ts';
import { signOut } from '../../utils/account.ts';
import { formatListTime } from '../../utils/formatTime.ts';
import defaultAvatarIcon from '../../assets/default-avatar.svg';
import savedMessagesIcon from '../../assets/saved-messages.svg';
import { IChat, IUser } from './IChat.ts';
import Message from './Message/Message.ts';
import { getResourceUrl, getChatSocketUrl, getChatFileUrl } from '../../api/config.ts';

export function formatUserList(userList: Array<IUser> | undefined) {
    return userList?.map((user: IUser) => `${user.login} (id: ${user.id})`).join(', ');
}

const formatUnread = (count: number) => (count > 99 ? '99+' : String(count));


const LISTS_REFRESH_INTERVAL_MS = 5000;
let activeChatId: number | null = null;
let activeChatIsDirect = false;
let activeChatIsSaved = false;
// The key of the open chat; null where it is not encrypted (groups, people
// without a key yet, the demo contacts).
let activeChatKey: CryptoKey | null = null;

// --- end-to-end encryption (utils/e2e.ts) ---

const MAX_MESSAGE_LENGTH = 4000;
const LOCKED_TEXT = '🔒 could not decrypt';
let myKeysPromise: Promise<StoredKeys | null> = Promise.resolve(null);

// The private key lives in this browser from the sign-in on. A session
// without it (another browser's data cleared, a session from before
// encryption) signs in again, which brings the key back.
const loadMyKeys = async () => {
    try {
        const me: any = await authApi.getUser();
        const keys = await loadKeys(me.response.id);
        if (!keys) {
            await signOut();
            Router.go('/sign-in');
        }
        return keys;
    } catch {
        return null;
    }
};

const chatKeys = new Map<string, Promise<CryptoKey>>();

// The key of a chat with the owner of this public key (one's own: Saved Messages).
const getChatKey = async (chatId: number, publicKey?: string | null) => {
    const keys = await myKeysPromise;
    if (!keys || !publicKey) {
        return null;
    }
    const name = `${chatId}:${publicKey}`;
    if (!chatKeys.has(name)) {
        chatKeys.set(name, deriveChatKey(keys.privateKey, publicKey, chatId));
    }
    return chatKeys.get(name)!.catch(() => null);
};

const openText = async (key: CryptoKey | null, text: string) => (
    key ? decryptText(key, text).catch(() => LOCKED_TEXT) : LOCKED_TEXT
);

const openMessage = async (message: any, key: CryptoKey | null) => (
    message.encrypted && message.content
        ? { ...message, content: await openText(key, message.content) }
        : message
);

// Pictures opened in the browser get a blob: address, freed when the chat closes.
let objectUrls: string[] = [];

const freeObjectUrls = () => {
    objectUrls.forEach((url) => URL.revokeObjectURL(url));
    objectUrls = [];
};

const showEncryptedImage = async (view: Message, message: any, key: CryptoKey | null) => {
    if (!key) {
        return;
    }
    try {
        const response = await fetch(getChatFileUrl(message.chat_id, message.file));
        if (!response.ok) {
            return;
        }
        const bytes = new Uint8Array(await decryptBytes(
            key,
            new Uint8Array(await response.arrayBuffer()),
        ));
        const url = URL.createObjectURL(new Blob([bytes], { type: detectImageType(bytes) }));
        objectUrls.push(url);
        view.showImage(url);
    } catch {
        // Left as the empty frame.
    }
};
let listsRefreshTimer: ReturnType<typeof setInterval> | null = null;

// Unread counters seen at the last refresh. A counter that grows in a chat
// that is not open means a new message there. The first look only remembers.
const knownUnread = new Map<number, number>();

const noticeNewUnread = (chats: { id: number, unread_count: number }[]) => {
    let hasNew = false;
    chats.forEach(({ id, unread_count: count }) => {
        const known = knownUnread.get(id);
        if (known !== undefined && count > known && id !== activeChatId) {
            hasNew = true;
        }
        knownUnread.set(id, count);
    });
    if (hasNew) {
        playIncomingSound();
    }
};

export async function loadContacts(contactList: any) {
    try {
        const response: any = await friendsApi.getFriends();
        noticeNewUnread(response.response
            .map((friend: any) => ({ id: friend.chat_id, unread_count: friend.unread_count })));

        const myKeys = await myKeysPromise;
        const items = await Promise.all(response.response.map(async (friend: any) => {
            const publicKey = friend.saved ? myKeys?.publicKey : friend.user.public_key;
            const last = friend.last_message;
            const lastText = last?.encrypted
                ? await openText(await getChatKey(friend.chat_id, publicKey), last.content)
                : last?.content;
            return {
                id: friend.chat_id,
                // The user's own chat for notes, always first in the list.
                isSaved: Boolean(friend.saved),
                title: friend.saved
                    ? 'Saved Messages'
                    : friend.user.display_name || friend.user.login,
                avatarUrl: friend.saved ? savedMessagesIcon : getResourceUrl(friend.user.avatar),
                lastMessage: describeSmileys(lastText),
                lastMessageTime: formatListTime(last?.time),
                unread_count: friend.unread_count,
                unreadText: formatUnread(friend.unread_count),
                isActive: friend.chat_id === activeChatId,
            };
        }));
        contactList.setProps({ items });
    } catch (error) {
        // eslint-disable-next-line
        console.log('error: ', error);
    }
}

export async function componentInit(сhatList: any) {
    try {
        const response = await chatApi.getChats() as { response: IChat[] };
        const chats = response.response;
        noticeNewUnread(chats);

        сhatList.setProps({
            items: chats.map((chat) => ({
                ...chat,
                isActive: chat.id === activeChatId,
                unreadText: formatUnread(chat.unread_count),
                avatarUrl: getResourceUrl(chat.avatar),
                lastMessageTime: formatListTime(chat.last_message?.time),
                lastMessage: describeSmileys(chat.last_message?.content),
            })),
        });
    } catch (error: any) {
        if (error?.reason === 'Cookie is not valid') {
            // The installed app has its own first screen with the ways in.
            Router.go(isInstalled() ? '/' : '/sign-in');
            return;
        }
        // eslint-disable-next-line
        console.log('error: ', error);
    }
}

const refreshLists = (chatPage: any) => Promise.all([
    componentInit(chatPage._children.chatList),
    loadContacts(chatPage._children.contactList),
]);

export const refreshActiveLists = () => (activeChatPage ? refreshLists(activeChatPage) : null);

// Other chats have no open socket, so their unread counters are polled.
export const startListsRefresh = (chatPage: any) => {
    activeChatId = null;
    myKeysPromise = loadMyKeys();
    if (listsRefreshTimer) {
        clearInterval(listsRefreshTimer);
    }
    refreshLists(chatPage);
    listsRefreshTimer = setInterval(() => {
        if (window.location.pathname === '/messenger') {
            refreshLists(chatPage);
        }
    }, LISTS_REFRESH_INTERVAL_MS);
};

export function getChatById(userChats: IChat[], chatId: number) {
    return userChats.find((chat: IChat) => chat.id === chatId);
}

export const openSettingsPage = (event: Event) => {
    event.preventDefault();
    event.stopPropagation();
    Router.go('/settings');
};

const PING_INTERVAL_MS = 30000;
let activeSocket: WebSocket | null = null;
let activeChatPage: any = null;

const TYPING_SEND_INTERVAL_MS = 2000;
const TYPING_VISIBLE_MS = 3500;
let lastTypingSentAt = 0;
let typingHideTimer: ReturnType<typeof setTimeout> | null = null;

const hideTyping = () => {
    document.querySelector('.chat-window-body__typing')
        ?.classList.remove('chat-window-body__typing_visible');
};

// Shows the dots until the other side stops typing or its message arrives.
const showTyping = (event: any) => {
    const indicator = document.querySelector('.chat-window-body__typing');
    const name = indicator?.querySelector('.chat-window-body__typing-name');
    if (!indicator || !name) {
        return;
    }
    name.textContent = activeChatIsDirect
        ? ''
        : event.user?.display_name || event.user?.login || '';
    indicator.classList.add('chat-window-body__typing_visible');

    if (typingHideTimer) {
        clearTimeout(typingHideTimer);
    }
    typingHideTimer = setTimeout(hideTyping, TYPING_VISIBLE_MS);
};

export const notifyTyping = () => {
    const now = Date.now();
    if (activeSocket?.readyState !== WebSocket.OPEN
        || now - lastTypingSentAt < TYPING_SEND_INTERVAL_MS) {
        return;
    }
    lastTypingSentAt = now;
    activeSocket.send(JSON.stringify({ type: 'typing' }));
};

const closeActiveSocket = () => {
    hideTyping();
    freeObjectUrls();
    activeSocket?.close();
    activeSocket = null;
};

// Back to the lists: on a phone the open chat covers them.
export const closeChat = () => {
    closeActiveSocket();
    activeChatId = null;
    if (activeChatPage) {
        activeChatPage.setProps({ activeChat: undefined });
        refreshLists(activeChatPage);
    }
};

export const createNewChat = async (event: Event, сhatList: any) => {
    event.preventDefault();
    event.stopPropagation();
    const title = await askText({
        title: 'new-chat.txt',
        label: 'Name of the new group chat',
        placeholder: 'Pigeon fans',
        okText: 'Create',
    });
    if (!title) {
        return;
    }
    try {
        await chatApi.createChat({ title });
        await componentInit(сhatList);
    } catch (error) {
        showError(error);
    }
};

// A picture for the open chat: from the paper clip, a paste or a drop. It
// comes back over the socket like any other message.
export const sendImage = async (file: File, caption = '') => {
    if (!activeChatId) {
        return false;
    }
    if (!isSendableImage(file)) {
        showError(null, 'Only png, jpeg, gif and webp images can be sent');
        return false;
    }
    if (file.size > MAX_SOURCE_BYTES) {
        showError(null, 'The picture is too big');
        return false;
    }
    const form = document.querySelector('.message-send-form');
    form?.classList.add('message-send-form_sending');
    const key = activeChatKey;
    try {
        const data = new FormData();
        const picture = await prepareImage(file, Boolean(key));
        if (key) {
            // The server gets bytes it cannot read, so it cannot shrink them either.
            const encrypted = await encryptBytes(key, await picture.arrayBuffer());
            data.append('file', new Blob([encrypted], { type: 'application/octet-stream' }), 'photo');
            data.append('content', caption ? await encryptText(key, caption) : '');
        } else {
            data.append('file', picture, file.name);
            data.append('content', caption);
        }
        await chatApi.sendFile(activeChatId, data, Boolean(key));
        return true;
    } catch (error) {
        showError(error, 'The picture could not be sent');
        return false;
    } finally {
        form?.classList.remove('message-send-form_sending');
    }
};

// Encrypting takes a moment: messages wait in line, so they keep their order.
let sendQueue = Promise.resolve();

export const sendMessage = (content: string) => {
    const text = content.trim().slice(0, MAX_MESSAGE_LENGTH);
    const socket = activeSocket;
    if (!text || socket?.readyState !== WebSocket.OPEN) {
        return false;
    }
    const key = activeChatKey;
    sendQueue = sendQueue
        .then(async () => {
            const message = key
                ? { type: 'message', content: await encryptText(key, text), encrypted: true }
                : { type: 'message', content: text };
            socket.send(JSON.stringify(message));
        })
        .catch(() => showError(null, 'The message could not be sent'));
    lastTypingSentAt = 0;
    return true;
};

// In group chats messages of other people are signed with a name and an avatar.
// How close to the newest message still counts as "at the end".
const CONVERSATION_END_PX = 120;

// The body is column-reverse: scrollTop is 0 at the newest message.
const isAtConversationEnd = () => {
    const body = document.querySelector('.chat-window-body');
    return !body || Math.abs(body.scrollTop) < CONVERSATION_END_PX;
};

// The button over the conversation that counts new messages arrived below
// while the reader is up in the history.
let unseenCount = 0;

const getNewMessagesButton = () => document
    .querySelector('.chat-window-body__new') as HTMLButtonElement | null;

const hideNewMessages = () => {
    unseenCount = 0;
    const button = getNewMessagesButton();
    if (button) {
        button.hidden = true;
    }
};

const showNewMessage = () => {
    unseenCount += 1;
    const button = getNewMessagesButton();
    if (button) {
        button.textContent = `↓ ${unseenCount} new ${unseenCount === 1 ? 'message' : 'messages'}`;
        button.hidden = false;
    }
};

// Read receipts: the others in the chat have read everything up to this id.
let othersReadId = 0;

// Own messages the others have read get the second tick.
const markReadMessages = () => {
    document.querySelectorAll('.chat-message__status:not(.chat-message__status_read)')
        .forEach((status) => {
            const id = Number(status.closest('.chat-message')?.getAttribute('data-message-id'));
            if (id && id <= othersReadId) {
                status.classList.add('chat-message__status_read');
                status.setAttribute('aria-label', 'Read');
            }
        });
};

const renderMessage = (
    message: any,
    userId: number,
    key: CryptoKey | null,
    isOlder = false,
) => {
    const isResponse = message.user_id !== userId;
    const author = isResponse && !activeChatIsDirect ? {
        name: message.user?.display_name || message.user?.login || 'Unknown',
        avatarUrl: getResourceUrl(message.user?.avatar) || defaultAvatarIcon,
    } : undefined;

    const view = new Message(message, isResponse, author, !isResponse && !activeChatIsSaved);
    if (message.encrypted && message.file) {
        showEncryptedImage(view, message, key);
    }
    if (isOlder) {
        view.addOlderMessage();
        markReadMessages();
        return;
    }
    // Someone reading the history is not thrown down to a new message;
    // one's own message and a reader at the bottom do follow it.
    const follow = !isResponse || isAtConversationEnd();
    view.addMessage(follow);
    markReadMessages();
    if (follow) {
        hideNewMessages();
    } else {
        showNewMessage();
    }
};

// History comes in pages of this size; a shorter page means it is all there.
const HISTORY_PAGE_SIZE = 20;
// Start loading the next page this close to the top of the conversation.
const HISTORY_PRELOAD_PX = 200;

const history = {
    oldestId: Infinity,
    hasMore: false,
    isLoading: false,
};

const resetHistory = () => {
    Object.assign(history, { oldestId: Infinity, hasMore: false, isLoading: false });
};

const rememberHistoryPage = (messages: any[]) => {
    messages.forEach((message) => {
        history.oldestId = Math.min(history.oldestId, message.id);
    });
    history.hasMore = messages.length === HISTORY_PAGE_SIZE;
    history.isLoading = false;
};

const getChatBody = () => document.querySelector('.chat-window-body') as HTMLElement | null;

// The body is column-reverse: scrollTop is 0 at the newest message and goes
// negative upwards, so the distance to the top is what is left of the range.
const isNearHistoryTop = (body: HTMLElement) => (
    body.scrollHeight - body.clientHeight - Math.abs(body.scrollTop) < HISTORY_PRELOAD_PX
);

const loadOlderMessages = () => {
    const body = getChatBody();
    if (!body || !history.hasMore || history.isLoading
        || activeSocket?.readyState !== WebSocket.OPEN || !isNearHistoryTop(body)) {
        return;
    }
    history.isLoading = true;
    activeSocket.send(JSON.stringify({ type: 'get older', content: history.oldestId }));
};

// A page that does not fill the window cannot be scrolled: load the next one.
const fillChatWindow = () => requestAnimationFrame(loadOlderMessages);

const handleChatScroll = () => {
    loadOlderMessages();
    if (isAtConversationEnd()) {
        hideNewMessages();
    }
};

const showConversationEnd = () => {
    getChatBody()?.scrollTo({ top: 0, behavior: 'smooth' });
    hideNewMessages();
};

// The body element lives as long as the page: the same handlers are added
// once (addEventListener ignores a repeated function).
const openPhoto = (event: Event) => {
    const image = (event.target as HTMLElement).closest('.chat-message__image') as HTMLElement;
    if (image?.dataset.full) {
        showPhoto(image.dataset.full!);
    }
};

// Pictures dropped on the conversation are sent to it.
const allowDrop = (event: DragEvent) => {
    if (event.dataTransfer?.types.includes('Files')) {
        event.preventDefault();
    }
};

const sendDroppedImages = (event: DragEvent) => {
    const files = [...(event.dataTransfer?.files ?? [])].filter((file) => file.type.startsWith('image/'));
    if (!files.length) {
        return;
    }
    event.preventDefault();
    files.reduce((queue, file) => queue.then(() => sendImage(file)), Promise.resolve(true));
};

const watchHistoryScroll = () => {
    const body = getChatBody();
    body?.addEventListener('scroll', handleChatScroll, { passive: true });
    body?.addEventListener('click', openPhoto);
    body?.addEventListener('dragover', allowDrop);
    body?.addEventListener('drop', sendDroppedImages);
    getNewMessagesButton()?.addEventListener('click', showConversationEnd);
};

const socketСonnection = async (chatId: number, token: string, chatPage: any) => {
    const user: any = await authApi.getUser();
    const userId = user.response.id;

    closeActiveSocket();
    const socket = new WebSocket(getChatSocketUrl(userId, chatId, token));
    activeSocket = socket;

    const pingInterval = setInterval(() => {
        if (socket.readyState === WebSocket.OPEN) {
            socket.send(JSON.stringify({ type: 'ping' }));
        }
    }, PING_INTERVAL_MS);

    resetHistory();
    hideNewMessages();
    othersReadId = 0;
    watchHistoryScroll();

    socket.addEventListener('open', () => {
        const messagesWrapper = document
            .querySelector('.chat-window-body__messages-wrapper');
        if (messagesWrapper) {
            messagesWrapper.innerHTML = '';
        }

        socket.send(JSON.stringify({
            content: '0',
            type: 'get old',
        }));
    });

    socket.addEventListener('close', (event) => {
        clearInterval(pingInterval);
        // The chat was deleted or this user removed from it by somebody else.
        if (socket === activeSocket && ['Chat deleted', 'Removed from chat'].includes(event.reason)) {
            closeChat();
        }
        // eslint-disable-next-line
        console.log(`Connection closed. Code: ${event.code} | Reason: ${event.reason}`);
    });

    // Encrypted messages are opened before they are shown. Events wait in line
    // for that, so they are handled in the order they came.
    const key = activeChatKey;
    const openAll = (messages: any[]) => Promise
        .all(messages.map((message) => openMessage(message, key)));

    const handleData = async (data: any) => {
        if (Array.isArray(data)) {
            // The first page: the newest messages, oldest of them first.
            rememberHistoryPage(data);
            (await openAll(data)).reverse()
                .forEach((message: any) => renderMessage(message, userId, key));
            fillChatWindow();
        } else if (data.type === 'older') {
            // Newest first, each one put on top: the oldest ends up highest.
            rememberHistoryPage(data.messages);
            (await openAll(data.messages))
                .forEach((message: any) => renderMessage(message, userId, key, true));
            fillChatWindow();
            return;
        } else if (data.type === 'chat') {
            chatPage._children.chatWindowHeader.setProps({ chatName: data.title });
            refreshLists(chatPage);
            return;
        } else if (data.type === 'read') {
            othersReadId = Math.max(othersReadId, Number(data.last_read_id) || 0);
            markReadMessages();
            return;
        } else if (data.type === 'typing') {
            showTyping(data);
            return;
        } else if (data.type === 'message') {
            if (data.user_id !== userId) {
                hideTyping();
                // In the open chat a sound only matters when the window is not in front.
                if (document.hidden || !document.hasFocus()) {
                    playIncomingSound();
                }
            }
            renderMessage(await openMessage(data, key), userId, key);
        } else {
            return;
        }
        refreshLists(chatPage);
    };

    let incoming = Promise.resolve();
    socket.addEventListener('message', (event) => {
        let data: any;
        try {
            data = JSON.parse(event.data);
        } catch (error) {
            console.error('Data parsing error:', error);
            return;
        }
        incoming = incoming.then(() => handleData(data)).catch(console.error);
    });
};

const getToken = async (chatId: number) => {
    const response: any = await chatApi.getToken(chatId);
    return response.response.token;
};

const openChat = async (
    chat: {
        id: number,
        title: string,
        isDirect: boolean,
        isSaved?: boolean,
        avatarUrl?: string,
        createdBy?: number,
    },
    chatWindowHeader: any,
    chatPage: any,
) => {
    try {
        const usersResponse: any = await chatApi.getChatUsers(chat.id);
        const users: IUser[] = usersResponse.response;
        const me: any = await authApi.getUser();

        // Chats of two and Saved Messages are encrypted once both sides have a key.
        const myKeys = await myKeysPromise;
        const partner = users.find((user) => user.id !== me.response.id);
        const partnerKey = chat.isSaved ? myKeys?.publicKey : partner?.public_key;
        const key = chat.isDirect ? await getChatKey(chat.id, partnerKey) : null;
        let subtitle = '';
        if (chat.isSaved) {
            subtitle = 'notes to self · 🔒 end-to-end encrypted';
        } else if (chat.isDirect) {
            subtitle = key
                ? '🔒 end-to-end encrypted'
                : `not encrypted: ${partner?.display_name || partner?.login} has no key yet`;
        }

        chatWindowHeader.setProps({
            isCreator: !chat.isDirect && chat.createdBy === me.response.id,
            chatName: chat.title,
            chatId: chat.id,
            isDirect: chat.isDirect,
            subtitle,
            avatarUrl: chat.avatarUrl,
            users,
            usersFormattedString: formatUserList(users),
        });
        activeChatPage = chatPage;
        activeChatId = chat.id;
        activeChatIsDirect = chat.isDirect;
        activeChatIsSaved = Boolean(chat.isSaved);
        activeChatKey = key;
        chatPage.setProps({ activeChat: chat });

        const token = await getToken(chat.id);
        await socketСonnection(chat.id, token, chatPage);
    } catch (error) {
        showError(error);
    }
};

export const openTheСhat = async (event: Event, chatWindowHeader: any, chatPage: any) => {
    const target = (event.target as HTMLElement).closest('.chat-list__item') as HTMLElement;
    if (!target) {
        return;
    }
    const id = Number(target.dataset.id);
    const isDirect = target.dataset.direct === 'true';
    const list = isDirect ? chatPage._children.contactList : chatPage._children.chatList;
    const item = list._props.items.find((chat: { id: number }) => chat.id === id);

    await openChat({
        id,
        title: item?.title ?? '',
        isDirect,
        isSaved: item?.isSaved,
        avatarUrl: item?.avatarUrl,
        createdBy: item?.created_by,
    }, chatWindowHeader, chatPage);
};

export const addFriend = async (login: string, form: any, chatPage: any) => {
    try {
        const response: any = await friendsApi.addFriend({ login });
        form.setProps({ value: '', error: '' });
        await loadContacts(chatPage._children.contactList);

        const chatId = response.response.chat_id;
        const contact = chatPage._children.contactList._props.items
            .find((item: { id: number }) => item.id === chatId);
        await openChat(
            {
                id: chatId,
                title: contact?.title ?? login,
                isDirect: true,
                avatarUrl: contact?.avatarUrl,
            },
            chatPage._children.chatWindowHeader,
            chatPage,
        );
    } catch (error: any) {
        form.setProps({ value: login, error: error?.reason || 'Something went wrong' });
    }
};
