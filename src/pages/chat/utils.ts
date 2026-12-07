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
import {
    askText, chooseAction, showError, showMessage, showPhoto,
} from '../../components/dialog/dialog.ts';
import {
    MAX_SOURCE_BYTES, detectImageType, isSendableImage, prepareImage,
} from '../../utils/images.ts';
import {
    decryptBytes, decryptText, deriveChatKey, encryptBytes, encryptText,
} from '../../utils/e2e.ts';
import { StoredKeys, loadKeys } from '../../utils/keyStore.ts';
import { signOut } from '../../utils/account.ts';
import LiveSocket from '../../utils/LiveSocket.ts';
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

// The chat on the screen. Everything that belongs to it is here and changes at
// once, so what is sent or shown cannot mix up two chats. Work that waits for
// something keeps its own reference and compares it afterwards.
interface ActiveChat {
    id: number;
    userId: number;
    isDirect: boolean;
    isSaved: boolean;
    // null: not encrypted (groups, people without a key yet, the demo contacts).
    key: CryptoKey | null;
}

let activeChat: ActiveChat | null = null;
let connection: LiveSocket | null = null;

// --- end-to-end encryption (utils/e2e.ts) ---

const MAX_MESSAGE_LENGTH = 4000;
const LOCKED_TEXT = '[could not decrypt]';

// The private key lives in this browser from the sign-in on. A session
// without it (cleared browser data, a session from before encryption) signs in
// again, which brings the key back.
const loadMyKeys = async () => {
    const me: any = await authApi.getUser();
    const keys = await loadKeys(me.response.id);
    if (!keys) {
        await signOut();
        Router.go('/sign-in');
        throw new Error('Sign in again to open your chats');
    }
    return keys;
};

// A failure (no network) is not remembered: the next chat or list asks again.
let myKeys: Promise<StoredKeys> | null = null;

const getMyKeys = () => {
    if (!myKeys) {
        const loading = loadMyKeys();
        myKeys = loading;
        loading.catch(() => {
            if (myKeys === loading) {
                myKeys = null;
            }
        });
    }
    return myKeys;
};

// The key of a chat with the owner of this public key (one's own: Saved Messages).
// null only for somebody without a key. Anything going wrong is an error and
// never "not encrypted": otherwise a hiccup would send messages in the open.
const getChatKey = async (chatId: number, publicKey?: string | null) => {
    if (!publicKey) {
        return null;
    }
    const keys = await getMyKeys();
    return deriveChatKey(keys.privateKey, publicKey, chatId);
};

// The lists refresh every few seconds: their keys are kept.
const previewKeys = new Map<string, CryptoKey | null>();

const getPreviewKey = async (chatId: number, publicKey?: string | null) => {
    const name = `${chatId}:${publicKey}`;
    if (!previewKeys.has(name)) {
        previewKeys.set(name, await getChatKey(chatId, publicKey));
    }
    return previewKeys.get(name)!;
};

const openText = async (key: CryptoKey | null, text: string) => (
    key ? decryptText(key, text).catch(() => LOCKED_TEXT) : LOCKED_TEXT
);

const openMessage = async (message: any, key: CryptoKey | null) => {
    if (!message.encrypted || !message.content) {
        return message;
    }
    const content = await openText(key, message.content);
    return { ...message, content, isLocked: content === LOCKED_TEXT };
};

// Pictures opened in the browser get a blob: address, freed when the chat closes.
let objectUrls: string[] = [];

const freeObjectUrls = () => {
    objectUrls.forEach((url) => URL.revokeObjectURL(url));
    objectUrls = [];
};

const showEncryptedImage = async (view: Message, message: any, chat: ActiveChat) => {
    if (!chat.key) {
        return;
    }
    try {
        const response = await fetch(getChatFileUrl(message.chat_id, message.file));
        if (!response.ok) {
            return;
        }
        const bytes = new Uint8Array(await decryptBytes(
            chat.key,
            new Uint8Array(await response.arrayBuffer()),
        ));
        if (chat !== activeChat) {
            return;
        }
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
        if (known !== undefined && count > known && id !== activeChat?.id) {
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

        const keys = await getMyKeys();
        const items = await Promise.all(response.response.map(async (friend: any) => {
            const publicKey = friend.saved ? keys.publicKey : friend.user.public_key;
            const last = friend.last_message;
            const lastText = last?.encrypted
                ? await openText(
                    // One friend's broken key must not take the whole list down.
                    await getPreviewKey(friend.chat_id, publicKey).catch(() => null),
                    last.content,
                )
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
                isActive: friend.chat_id === activeChat?.id,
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
                isActive: chat.id === activeChat?.id,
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
    leaveChat();
    // Somebody else may have signed in since.
    myKeys = null;
    previewKeys.clear();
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
    leaveChat();
    Router.go('/settings');
};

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
    name.textContent = activeChat?.isDirect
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
    if (now - lastTypingSentAt >= TYPING_SEND_INTERVAL_MS && connection?.send({ type: 'typing' })) {
        lastTypingSentAt = now;
    }
};

// Counts the chats asked for: an answer for any but the last one is too late.
let openAttempt = 0;

function leaveChat() {
    openAttempt += 1;
    connection?.close();
    connection = null;
    activeChat = null;
    hideTyping();
    freeObjectUrls();
}

// Back to the lists: on a phone the open chat covers them.
export const closeChat = () => {
    leaveChat();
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

// A picture from the paper clip, a paste or a drop. It comes back over the
// socket like any other message.
const sendImage = async (chat: ActiveChat, file: File) => {
    if (!isSendableImage(file)) {
        showError(null, 'Only png, jpeg, gif and webp images can be sent');
        return;
    }
    if (file.size > MAX_SOURCE_BYTES) {
        showError(null, 'The picture is too big');
        return;
    }
    const form = document.querySelector('.message-send-form');
    form?.classList.add('message-send-form_sending');
    try {
        const data = new FormData();
        const picture = await prepareImage(file, Boolean(chat.key));
        if (chat.key) {
            // The server gets bytes it cannot read, so it cannot shrink them either.
            const encrypted = await encryptBytes(chat.key, await picture.arrayBuffer());
            data.append('file', new Blob([encrypted], { type: 'application/octet-stream' }), 'photo');
        } else {
            data.append('file', picture, file.name);
        }
        await chatApi.sendFile(chat.id, data, Boolean(chat.key));
    } catch (error) {
        showError(error, 'The picture could not be sent');
    } finally {
        form?.classList.remove('message-send-form_sending');
    }
};

// Several pictures go one after another, in the order they were given, all to
// the chat that is open now, whichever is open by the time of the last one.
export const sendImages = async (files: File[]) => {
    const chat = activeChat;
    if (chat) {
        await files.reduce(
            (queue, file) => queue.then(() => sendImage(chat, file)),
            Promise.resolve(),
        );
    }
};

// The text of a message as the server gets it.
const closeText = async (chat: ActiveChat, text: string) => (chat.key
    ? { content: await encryptText(chat.key, text), encrypted: true }
    : { content: text });

const postMessage = async (chat: ActiveChat, text: string) => {
    await chatApi.sendMessage(chat.id, await closeText(chat, text));
};

// Messages wait in line, so they keep their order.
let sendQueue = Promise.resolve();

// A request and not the socket: it says whether the message has arrived. One
// that has not goes back to the field it was typed in (giveBack).
// eslint-disable-next-line no-unused-vars
export const sendMessage = (content: string, giveBack: (text: string) => void = () => {}) => {
    const text = content.trim().slice(0, MAX_MESSAGE_LENGTH);
    const chat = activeChat;
    if (!text || !chat) {
        return false;
    }
    sendQueue = sendQueue
        .then(() => postMessage(chat, text))
        .catch((error: any) => {
            const reason = error?.reason || 'Check the connection and try again';
            if (activeChat?.id === chat.id) {
                giveBack(text);
                showMessage('error.txt', `The message was not sent. ${reason}`);
            } else {
                showMessage('error.txt', `This message was not sent: "${text}". ${reason}`);
            }
        });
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

// The messages on the screen, opened, by their id.
const shownMessages = new Map<number, { message: any, view: Message }>();

const renderMessage = (message: any, chat: ActiveChat, isOlder = false) => {
    const isResponse = message.user_id !== chat.userId;
    const author = isResponse && !chat.isDirect ? {
        name: message.user?.display_name || message.user?.login || 'Unknown',
        avatarUrl: getResourceUrl(message.user?.avatar) || defaultAvatarIcon,
    } : undefined;

    const view = new Message(message, isResponse, author, !isResponse && !chat.isSaved);
    shownMessages.set(message.id, { message, view });
    if (message.encrypted && message.file) {
        showEncryptedImage(view, message, chat);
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
    newestId: 0,
    hasMore: false,
    // The first page is on the screen.
    isShown: false,
    isLoading: false,
};

const resetHistory = () => {
    Object.assign(history, {
        oldestId: Infinity, newestId: 0, hasMore: false, isLoading: false, isShown: false,
    });
};

const rememberHistoryPage = (messages: any[]) => {
    messages.forEach((message) => {
        history.oldestId = Math.min(history.oldestId, message.id);
        history.newestId = Math.max(history.newestId, message.id);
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
    if (!body || !history.hasMore || history.isLoading || !connection || !isNearHistoryTop(body)) {
        return;
    }
    history.isLoading = connection.send({ type: 'get older', content: history.oldestId });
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

const editMessage = async (chat: ActiveChat, message: any, value = message.content) => {
    const text = await askText({
        title: 'edit-message.txt',
        label: 'Edit the message',
        okText: 'Save',
        value,
        maxLength: MAX_MESSAGE_LENGTH,
    });
    if (!text || text === message.content) {
        return;
    }
    try {
        await chatApi.editMessage(chat.id, message.id, await closeText(chat, text));
    } catch (error: any) {
        await showError(error, 'The message was not changed. Check the connection and try again');
        // Without an answer of the server the new text is worth another try.
        if (!error?.reason) {
            await editMessage(chat, message, text);
        }
    }
};

// One's own message goes for oneself or for everybody, somebody else's only
// for oneself; in Saved Messages there is nobody else to ask about.
const deleteMessage = async (chat: ActiveChat, message: any) => {
    const forMe = { value: 'me', text: 'Delete for me' };
    const forEveryone = {
        value: 'everyone',
        text: chat.isDirect ? 'Delete for both' : 'Delete for everyone',
        isDanger: true,
    };
    const isOwn = message.user_id === chat.userId;
    let choices = isOwn ? [forMe, forEveryone] : [forMe];
    let text = isOwn
        ? 'Delete this message?'
        : 'Delete this message for you? The others will still see it.';
    if (chat.isSaved) {
        choices = [{ ...forEveryone, text: 'Delete' }];
        text = 'Delete this message?';
    } else if (chat.isDirect && !isOwn) {
        text = 'Delete this message for you? The other person will still see it.';
    }

    const choice = await chooseAction({ title: 'delete-message.txt', text, choices });
    if (!choice) {
        return;
    }
    try {
        await chatApi.deleteMessage(chat.id, message.id, choice === 'everyone');
    } catch (error) {
        showError(error, 'The message was not deleted. Check the connection and try again');
    }
};

const handleMessageClick = (event: Event) => {
    const target = event.target as HTMLElement;
    const element = target.closest('.chat-message') as HTMLElement | null;
    const action = (target.closest('.chat-message__action') as HTMLElement | null)?.dataset.action;

    // Without a mouse a tap on a message shows its buttons, another one hides them.
    const wasSelected = element?.classList.contains('chat-message_selected');
    document.querySelectorAll('.chat-message_selected')
        .forEach((selected) => selected.classList.remove('chat-message_selected'));
    if (!action && !wasSelected && target.closest('.chat-message__element')) {
        element?.classList.add('chat-message_selected');
    }

    const shown = shownMessages.get(Number(element?.dataset.messageId));
    const photo = (target.closest('.chat-message__image') as HTMLElement | null)?.dataset.full;
    if (photo) {
        showPhoto(photo);
    } else if (shown && activeChat && action === 'edit') {
        editMessage(activeChat, shown.message);
    } else if (shown && activeChat && action === 'delete') {
        deleteMessage(activeChat, shown.message);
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
    sendImages(files);
};

// The body element lives as long as the page: the same handlers are added
// once (addEventListener ignores a repeated function).
const watchHistoryScroll = () => {
    const body = getChatBody();
    body?.addEventListener('scroll', handleChatScroll, { passive: true });
    body?.addEventListener('click', handleMessageClick);
    body?.addEventListener('dragover', allowDrop);
    body?.addEventListener('drop', sendDroppedImages);
    getNewMessagesButton()?.addEventListener('click', showConversationEnd);
};

const clearMessages = () => {
    const wrapper = document.querySelector('.chat-window-body__messages-wrapper');
    if (wrapper) {
        wrapper.innerHTML = '';
    }
    shownMessages.clear();
};

const showConnectionLost = (isLost: boolean) => {
    const notice = document.querySelector('.chat-window-body__offline') as HTMLElement | null;
    if (notice) {
        notice.hidden = !isLost;
    }
};

const showEditedMessage = (message: any) => {
    const shown = shownMessages.get(message.id);
    if (shown && shown.message.edited_at !== message.edited_at) {
        shown.message = message;
        shown.view.showEdited(message);
        markReadMessages();
    }
};

const removeMessage = (id: number) => {
    shownMessages.get(id)?.view.getContent().remove();
    shownMessages.delete(id);
};

// What was edited or deleted while there was no connection, as far as the
// newest page reaches.
const syncShownMessages = (messages: any[]) => {
    messages.forEach(showEditedMessage);
    const ids = new Set(messages.map((message) => message.id));
    const reachesFrom = messages.length < HISTORY_PAGE_SIZE ? 0 : Math.min(...ids);
    [...shownMessages.keys()]
        .filter((id) => id >= reachesFrom && !ids.has(id))
        .forEach(removeMessage);
};

// The newest page comes when the chat opens and after every reconnection. The
// second time only what was missed is added, and the reader stays where they are.
const showNewestPage = (page: any[], messages: any[], chat: ActiveChat) => {
    const missed = messages.filter((message) => message.id > history.newestId);
    // A whole page missed: there may be more in between, so start over.
    if (!history.newestId || missed.length === HISTORY_PAGE_SIZE) {
        clearMessages();
        resetHistory();
        rememberHistoryPage(page);
        messages.reverse().forEach((message) => renderMessage(message, chat));
    } else {
        syncShownMessages(messages);
        missed.reverse().forEach((message) => {
            history.newestId = message.id;
            renderMessage(message, chat);
        });
    }
};

const handleData = async (data: any, chat: ActiveChat, chatPage: any) => {
    const open = (messages: any[]) => Promise
        .all(messages.map((message) => openMessage(message, chat.key)));
    const messages = await open(
        Array.isArray(data)
            ? data
            : data.messages ?? (['message', 'edited'].includes(data.type) ? [data] : []),
    );
    // Opening takes a moment, and another chat may be on the screen by now.
    if (chat !== activeChat) {
        return;
    }

    if (Array.isArray(data)) {
        showNewestPage(data, messages, chat);
        history.isShown = true;
        history.isLoading = false;
        fillChatWindow();
    } else if (data.type === 'older') {
        // Asked for twice around a reconnection: the second answer is not needed.
        if (data.before !== history.oldestId) {
            return;
        }
        // Newest first, each one put on top: the oldest ends up highest.
        rememberHistoryPage(data.messages);
        messages.forEach((message) => renderMessage(message, chat, true));
        fillChatWindow();
        return;
    } else if (data.type === 'edited') {
        showEditedMessage(messages[0]);
    } else if (data.type === 'deleted') {
        removeMessage(data.id);
        fillChatWindow();
    } else if (data.type === 'chat') {
        chatPage._children.chatWindowHeader.setProps({ chatName: data.title });
    } else if (data.type === 'read') {
        othersReadId = Math.max(othersReadId, Number(data.last_read_id) || 0);
        markReadMessages();
        return;
    } else if (data.type === 'typing') {
        showTyping(data);
        return;
    } else if (data.type === 'message') {
        // The first page is still on its way and will have this message too.
        if (!history.isShown || data.id <= history.newestId) {
            return;
        }
        if (data.user_id !== chat.userId) {
            hideTyping();
            // In the open chat a sound only matters when the window is not in front.
            if (document.hidden || !document.hasFocus()) {
                playIncomingSound();
            }
        }
        history.newestId = data.id;
        history.oldestId = Math.min(history.oldestId, data.id);
        renderMessage(messages[0], chat);
    } else {
        return;
    }
    refreshLists(chatPage);
};

// Reasons the server gives when there is no chat (or no session) to come back to.
const FINAL_REASONS = ['Chat deleted', 'Removed from chat', 'No chat', 'Cookie is not valid'];

const connectTo = (chat: ActiveChat, chatPage: any) => {
    // Encrypted messages are opened before they are shown. Events wait in line
    // for that, so they are handled in the order they came.
    let incoming = Promise.resolve();

    const socket = new LiveSocket({
        getUrl: async () => {
            const response: any = await chatApi.getToken(chat.id);
            return getChatSocketUrl(chat.userId, chat.id, response.response.token);
        },
        onOpen: () => {
            history.isLoading = false;
            socket.send({ type: 'get old', content: '0' });
        },
        onData: (data) => {
            incoming = incoming.then(() => handleData(data, chat, chatPage)).catch(console.error);
        },
        onStatus: (isOnline) => showConnectionLost(!isOnline),
        finalReasons: FINAL_REASONS,
        onFinal: closeChat,
    });
    return socket;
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
    openAttempt += 1;
    const attempt = openAttempt;
    try {
        const [usersResponse, meResponse]: any[] = await Promise.all([
            chatApi.getChatUsers(chat.id), authApi.getUser(),
        ]);
        const users: IUser[] = usersResponse.response;
        const userId = meResponse.response.id;

        // Chats of two are encrypted once both sides have a key; a direct chat
        // with nobody else in it is Saved Messages.
        const partner = users.find((user) => user.id !== userId);
        let key: CryptoKey | null = null;
        if (chat.isDirect) {
            const publicKey = partner ? partner.public_key : (await getMyKeys()).publicKey;
            key = await getChatKey(chat.id, publicKey);
        }

        // Another chat was asked for in the meantime, or the page was left.
        if (attempt !== openAttempt) {
            return;
        }

        // Everything is at hand: from here on nothing waits, so the previous
        // chat stays whole until this one replaces it.
        leaveChat();
        activeChat = {
            id: chat.id, userId, isDirect: chat.isDirect, isSaved: chat.isDirect && !partner, key,
        };
        activeChatPage = chatPage;

        let subtitle = '';
        if (chat.isDirect && key) {
            subtitle = `${partner ? '' : 'notes to self · '}end-to-end encrypted`;
        } else if (chat.isDirect) {
            subtitle = `not encrypted: ${partner?.display_name || partner?.login} has no key yet`;
        }
        chatWindowHeader.setProps({
            isCreator: !chat.isDirect && chat.createdBy === userId,
            chatName: chat.title,
            chatId: chat.id,
            isDirect: chat.isDirect,
            subtitle,
            avatarUrl: chat.avatarUrl,
            users,
            usersFormattedString: formatUserList(users),
        });
        chatPage.setProps({ activeChat: chat });

        clearMessages();
        resetHistory();
        hideNewMessages();
        showConnectionLost(false);
        othersReadId = 0;
        watchHistoryScroll();
        connection = connectTo(activeChat, chatPage);
    } catch (error) {
        if (attempt === openAttempt) {
            showError(error, 'The chat could not be opened. Check the connection and try again');
        }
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
