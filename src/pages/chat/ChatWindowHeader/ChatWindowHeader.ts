import Block from '../../../core/Block.ts';
import template from './template.ts';
import {
    Button,
} from '../../../components/index.ts';
import chatApi from '../../../api/chatApi.ts';
import usersApi from '../../../api/usersApi.ts';
import chatSettingsIcon from '../../../assets/chat-settings.svg';
import { IUser } from '../IChat.ts';
import {
    formatUserList,
} from '../utils.ts';
import { IChatWindowHeader } from './IChatWindowHeader.ts';

const handlerUserSettingsClick = (event: Event) => {
    event.preventDefault();
    event.stopPropagation();
    document.querySelector('.chat-window-header__settings-wrapper')?.classList
        .toggle('chat-window-header__settings-wrapper_active');
};

export default class chatWindowHeader extends Block<IChatWindowHeader> {
    constructor(chatName: string, chatId?: number, users?: IUser[]) {
        const userSettingsButton = new Button('button', {
            text: '',
            icon: `${chatSettingsIcon}`,
            attr: {
                class: 'chat-window-header__settings',
            },
            events: {
                click: handlerUserSettingsClick,
            },
        });

        const addUsersButton = new Button('button', {
            text: 'Add users',
            attr: {
                class: 'chat-window-header__add-user-button',
            },
            events: {
                click: (event: Event) => this.handlerAddUsersButtonClick(event),
            },
        });

        const deleteUsersButton = new Button('button', {
            text: 'Delete users',
            attr: {
                class: 'chat-window-header__delete-user-button',
            },
            events: {
                click: (event: Event) => this.handlerDeleteUsersButtonClick(event),
            },
        });

        const usersFormattedString = '';

        super('div', {
            chatName,
            chatId,
            users,
            usersFormattedString,
            userSettingsButton,
            addUsersButton,
            deleteUsersButton,
        });
    }

    handlerAddUsersButtonClick = async (event: Event) => {
        event.preventDefault();
        event.stopPropagation();
        // eslint-disable-next-line
        const login = prompt('Enter the user login');
        if (!login) {
            return;
        }
        try {
            const found: any = await usersApi.searchUser({ login });
            const user = found.response.find((item: IUser) => item.login === login);
            if (!user) {
                throw new Error(`User "${login}" not found`);
            }
            await chatApi.addUsersToChat({ users: [user.id], chatId: this._props.chatId });
            await this.refreshUsers();
        } catch (error: any) {
            // eslint-disable-next-line
            alert(error?.reason || error?.message || 'Error adding user to chat');
        }
    };

    handlerDeleteUsersButtonClick = async (event: Event) => {
        event.preventDefault();
        event.stopPropagation();
        // eslint-disable-next-line
        const login = prompt('Enter the user login');
        if (!login) {
            return;
        }
        try {
            const user = this._props.users?.find((item: IUser) => item.login === login);
            if (!user) {
                throw new Error(`User "${login}" is not in this chat`);
            }
            await chatApi.deleteUsersFromChat({ users: [user.id], chatId: this._props.chatId });
            await this.refreshUsers();
        } catch (error: any) {
            // eslint-disable-next-line
            alert(error?.reason || error?.message || 'Error deleting user from chat');
        }
    };

    async refreshUsers() {
        const response: any = await chatApi.getChatUsers(Number(this._props.chatId));
        const users = response.response;

        this.setProps({
            ...this._props,
            users,
            usersFormattedString: formatUserList(users),
        });
    }

    render() {
        return this.compile(template, this._props);
    }
}
