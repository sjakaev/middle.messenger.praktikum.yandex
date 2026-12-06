import {
    Link, Button,
} from '../../components/index.ts';
import ChatWindowBody from './ChatWindowBody/ChatWindowBody.ts';
import ChatList from './ChatList/ChatList.ts';
import ContactList from './ContactList/ContactList.ts';
import AddFriend from './AddFriend/AddFriend.ts';
import MessageSendForm from './MessageSendForm/MessageSendForm.ts';
import ChatWindowHeader from './ChatWindowHeader/ChatWindowHeader.ts';
import { IChatListItem } from '../index.ts';

export interface IUser {
    id: number;
    first_name: string;
    second_name: string;
    display_name: string;
    avatar: string;
    email: string;
    login: string;
    phone: string;
    role?: string;
    public_key?: string | null;
}

export interface IMessage {
    user: IUser;
    time: string;
    content: string;
}

export interface IChat {
    id: number;
    title: string;
    avatar: string;
    unread_count: number;
    created_by: number;
    last_message: IMessage;
}

export interface IChatPageProps {
    userSettingsButton: Link;
    addFriend: AddFriend;
    contactList: ContactList;
    chatList: ChatList;
    buttonCreateNewChat: Button;
    messageSendForm: MessageSendForm;
    chatWindowHeader: ChatWindowHeader;
    chatWindowBody: ChatWindowBody;
    chats: IChatListItem[];
    activeChat?: any;
    canEnableNotifications?: boolean;
    isMaximized?: boolean;
    // eslint-disable-next-line no-unused-vars
    events?: { [key: string]: (event: Event) => void };
    chatId?: number;
    chatUsers?: any;
}

export type Chats = IChat[];
