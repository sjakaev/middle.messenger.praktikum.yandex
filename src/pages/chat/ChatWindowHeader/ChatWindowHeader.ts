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
    refreshActiveLists,
    closeChat,
} from '../utils.ts';
import { getResourceUrl } from '../../../api/config.ts';
import {
    askText, confirmAction, showError,
} from '../../../components/dialog/dialog.ts';
import { IChatWindowHeader } from './IChatWindowHeader.ts';
import { prepareImage } from '../../../utils/images.ts';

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

        const renameChatButton = new Button('button', {
            text: 'Rename chat',
            attr: {
                class: 'chat-window-header__menu-button',
            },
            events: {
                click: (event: Event) => this.handlerRenameChat(event),
            },
        });

        // Only the creator of a group chat may delete it, for everybody.
        const deleteChatButton = new Button('button', {
            text: 'Delete chat',
            attr: {
                class: 'chat-window-header__menu-button chat-window-header__menu-button_danger',
            },
            events: {
                click: (event: Event) => this.handlerDeleteChat(event),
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
            renameChatButton,
            deleteChatButton,
            events: {
                change: (event: Event) => this.handlerAvatarChange(event),
                click: (event: Event) => {
                    if ((event.target as HTMLElement).closest('.chat-window-header__back')) {
                        closeChat();
                    }
                },
            },
        });
    }

    closeMenu() {
        this._element.querySelector('.chat-window-header__settings-wrapper')
            ?.classList.remove('chat-window-header__settings-wrapper_active');
    }

    handlerRenameChat = async (event: Event) => {
        event.preventDefault();
        event.stopPropagation();
        this.closeMenu();
        const title = await askText({
            title: 'rename.txt',
            label: 'New name of the chat',
            value: this._props.chatName,
            okText: 'Rename',
        });
        if (!title || title === this._props.chatName) {
            return;
        }
        try {
            await chatApi.renameChat(Number(this._props.chatId), { title });
            // The header and the lists change on the "chat" event of the socket.
        } catch (error) {
            showError(error, 'Error renaming the chat');
        }
    };

    handlerDeleteChat = async (event: Event) => {
        event.preventDefault();
        event.stopPropagation();
        this.closeMenu();
        const isConfirmed = await confirmAction({
            title: 'delete.txt',
            text: `Delete "${this._props.chatName}" with all its messages for every member?`,
            okText: 'Delete',
            isDanger: true,
        });
        if (!isConfirmed) {
            return;
        }
        try {
            await chatApi.deleteChat({ chatId: this._props.chatId });
            closeChat();
        } catch (error) {
            showError(error, 'Error deleting the chat');
        }
    };

    handlerAvatarChange = async (event: Event) => {
        const input = event.target as HTMLInputElement;
        const file = input.files?.[0];
        if (!file || !input.classList.contains('chat-window-header__avatar-input')) {
            return;
        }
        try {
            const data = new FormData();
            data.append('chatId', String(this._props.chatId));
            data.append('avatar', await prepareImage(file), file.name);

            const response: any = await chatApi.uploadChatAvatar(data);
            this.setProps({
                ...this._props,
                avatarUrl: getResourceUrl(response.response.avatar),
            });
            refreshActiveLists();
        } catch (error) {
            showError(error, 'Error changing the chat avatar');
        }
    };

    handlerAddUsersButtonClick = async (event: Event) => {
        event.preventDefault();
        event.stopPropagation();
        this.closeMenu();
        const login = await askText({
            title: 'add-user.txt',
            label: 'Login of the person to add',
            okText: 'Add',
        });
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
        } catch (error) {
            showError(error, 'Error adding the user to the chat');
        }
    };

    handlerDeleteUsersButtonClick = async (event: Event) => {
        event.preventDefault();
        event.stopPropagation();
        this.closeMenu();
        const login = await askText({
            title: 'remove-user.txt',
            label: 'Login of the member to remove',
            okText: 'Remove',
        });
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
        } catch (error) {
            showError(error, 'Error removing the user from the chat');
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
