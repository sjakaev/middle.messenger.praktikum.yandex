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
import { MAX_SOURCE_BYTES, isSendableImage, prepareImage } from '../../utils/images.ts';
import { formatListTime } from '../../utils/formatTime.ts';
import defaultAvatarIcon from '../../assets/default-avatar.svg';
import savedMessagesIcon from '../../assets/saved-messages.svg';
import { IChat, IUser } from './IChat.ts';
import Message from './Message/Message.ts';
import { getResourceUrl, getChatSocketUrl } from '../../api/config.ts';

export function formatUserList(userList: Array<IUser> | undefined) {
    return userList?.map((user: IUser) => `${user.login} (id: ${user.id})`).join(', ');
}

const formatUnread = (count: number) => (count > 99 ? '99+' : String(count));


const LISTS_REFRESH_INTERVAL_MS = 5000;
let activeChatId: number | null = null;
let activeChatIsDirect = false;
let activeChatIsSaved = false;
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

        contactList.setProps({
            items: response.response.map((friend: any) => ({
                id: friend.chat_id,
                // The user's own chat for notes, always first in the list.
                isSaved: Boolean(friend.saved),
                title: friend.saved
                    ? 'Saved Messages'
                    : friend.user.display_name || friend.user.login,
                avatarUrl: friend.saved ? savedMessagesIcon : getResourceUrl(friend.user.avatar),
                lastMessage: describeSmileys(friend.last_message?.content),
                lastMessageTime: formatListTime(friend.last_message?.time),
                unread_count: friend.unread_count,
                unreadText: formatUnread(friend.unread_count),
                isActive: friend.chat_id === activeChatId,
            })),
        });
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
    try {
        const data = new FormData();
        data.append('file', await prepareImage(file), file.name);
        data.append('content', caption);
        await chatApi.sendFile(activeChatId, data);
        return true;
    } catch (error) {
        showError(error, 'The picture could not be sent');
        return false;
    } finally {
        form?.classList.remove('message-send-form_sending');
    }
};

export const sendMessage = (content: string) => {
    if (!content.trim() || activeSocket?.readyState !== WebSocket.OPEN) {
        return false;
    }
    activeSocket.send(JSON.stringify({ content, type: 'message' }));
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

const renderMessage = (message: any, userId: number, isOlder = false) => {
    const isResponse = message.user_id !== userId;
    const author = isResponse && !activeChatIsDirect ? {
        name: message.user?.display_name || message.user?.login || 'Unknown',
        avatarUrl: getResourceUrl(message.user?.avatar) || defaultAvatarIcon,
    } : undefined;

    const view = new Message(message, isResponse, author, !isResponse && !activeChatIsSaved);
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
    if (image) {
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

    socket.addEventListener('message', (event) => {
        let data;
        try {
            data = JSON.parse(event.data);
        } catch (error) {
            console.error('Data parsing error:', error);
            return;
        }

        if (Array.isArray(data)) {
            // The first page: the newest messages, oldest of them first.
            rememberHistoryPage(data);
            data.reverse().forEach((message: any) => renderMessage(message, userId));
            fillChatWindow();
        } else if (data.type === 'older') {
            // Newest first, each one put on top: the oldest ends up highest.
            rememberHistoryPage(data.messages);
            data.messages.forEach((message: any) => renderMessage(message, userId, true));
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
            renderMessage(data, userId);
        } else {
            return;
        }
        refreshLists(chatPage);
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

        chatWindowHeader.setProps({
            isCreator: !chat.isDirect && chat.createdBy === me.response.id,
            chatName: chat.title,
            chatId: chat.id,
            isDirect: chat.isDirect,
            isSaved: Boolean(chat.isSaved),
            avatarUrl: chat.avatarUrl,
            users,
            usersFormattedString: formatUserList(users),
        });
        activeChatPage = chatPage;
        activeChatId = chat.id;
        activeChatIsDirect = chat.isDirect;
        activeChatIsSaved = Boolean(chat.isSaved);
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
