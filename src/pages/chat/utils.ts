import Router from '../../core/Router.ts';
import './MessageSendForm/messageSendForm.scss';
import './ChatSearch/chatSearch.scss';
import './ChatList/chatList.scss';
import './ChatWindowHeader/chatWindowHeader.scss';
import './ChatWindowBody/chatWindowBody.scss';
import chatApi from '../../api/chatApi.ts';
import authApi from '../../api/authApi.ts';
import { IChat, IUser } from './IChat.ts';
import Message from './Message/Message.ts';
import { getResourceUrl, getChatSocketUrl } from '../../api/config.ts';

export function formatUserList(userList: Array<IUser> | undefined) {
    return userList?.map((user: IUser) => `${user.login} (id: ${user.id})`).join(', ');
}

const formatTime = (time?: string) => {
    if (!time) {
        return '';
    }
    const date = new Date(time);
    const isToday = date.toDateString() === new Date().toDateString();
    return isToday
        ? date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        : date.toLocaleDateString([], { day: '2-digit', month: '2-digit' });
};

const showError = (error: any) => {
    // eslint-disable-next-line
    console.log('error: ', error);
    // eslint-disable-next-line
    alert(error?.reason || 'Something went wrong');
};

export async function componentInit(сhatList: any) {
    try {
        const response = await chatApi.getChats() as { response: IChat[] };
        const chats = response.response;

        сhatList.setProps({
            items: chats.map((chat) => ({
                ...chat,
                avatarUrl: getResourceUrl(chat.avatar),
                lastMessageTime: formatTime(chat.last_message?.time),
            })),
        });
    } catch (error: any) {
        if (error?.reason === 'Cookie is not valid') {
            Router.go('/');
            return;
        }
        // eslint-disable-next-line
        console.log('error: ', error);
    }
}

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

const closeActiveSocket = () => {
    activeSocket?.close();
    activeSocket = null;
};

export const createNewChat = async (event: Event, сhatList: any) => {
    event.preventDefault();
    event.stopPropagation();
    // eslint-disable-next-line
    const chatTitle = prompt('Enter the name of the new chat room');
    if (!chatTitle) {
        return;
    }
    try {
        await chatApi.createChat({ title: chatTitle });
        await componentInit(сhatList);
    } catch (error) {
        showError(error);
    }
};

export const deleteChat = async (event: Event, сhatList: any) => {
    event.preventDefault();
    event.stopPropagation();
    // eslint-disable-next-line
    const chatId = prompt('Enter chat id');
    if (!chatId) {
        return;
    }
    try {
        await chatApi.deleteChat({ chatId });
        if (activeChatPage?._props.activeChat?.id === Number(chatId)) {
            closeActiveSocket();
            activeChatPage.setProps({ activeChat: undefined });
        }
        await componentInit(сhatList);
    } catch (error) {
        showError(error);
    }
};

export const sendMessage = (content: string) => {
    if (!content.trim() || activeSocket?.readyState !== WebSocket.OPEN) {
        return false;
    }
    activeSocket.send(JSON.stringify({ content, type: 'message' }));
    return true;
};

const renderMessage = (message: any, userId: number) => {
    new Message(message, message.user_id !== userId).addMessage();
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
            data.reverse().forEach((message: any) => renderMessage(message, userId));
        } else if (data.type === 'message') {
            renderMessage(data, userId);
        } else {
            return;
        }
        componentInit(chatPage._children.chatList);
    });
};

const getToken = async (chatId: number) => {
    const response: any = await chatApi.getToken(chatId);
    return response.response.token;
};

const getChatAndUsers = async (chatId: string) => {
    const responseGetChatUsers: any = await chatApi.getChatUsers(Number(chatId));
    const responseGetChats = await chatApi.getChats() as { response: IChat[] } as any;

    const chats = responseGetChats.response;
    const activeChat = getChatById(chats, Number(chatId));
    const users = responseGetChatUsers.response;

    return { activeChat, users };
};

const updateChatWindowHeader = (chatWindowHeader: any, activeChat: IChat
    | undefined, users: IUser[]) => {
    chatWindowHeader.setProps({
        chatName: activeChat?.title,
        chatId: activeChat?.id,
        users,
        usersFormattedString: formatUserList(users),
    });
};

export const openTheСhat = async (event: Event, chatWindowHeader: any, chatPage: any) => {
    const target = (event.target as HTMLElement).closest('.chat-list__item');
    if (!target) {
        return;
    }
    const chatId = target.getAttribute('data-id')!;
    try {
        const { activeChat, users } = await getChatAndUsers(chatId);
        updateChatWindowHeader(chatWindowHeader, activeChat, users);
        activeChatPage = chatPage;
        chatPage.setProps({ activeChat });

        const token = await getToken(activeChat!.id);
        await socketСonnection(activeChat!.id, token, chatPage);
    } catch (error) {
        showError(error);
    }
};
