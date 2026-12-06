import Block from '../../../core/Block.ts';
import template from './template.ts';

export interface IContact {
    id: number;
    title: string;
    avatarUrl: string;
    lastMessage: string;
    lastMessageTime: string;
    unread_count: number;
    isActive: boolean;
    isSaved?: boolean;
}

export interface IContactList {
    // eslint-disable-next-line no-unused-vars
    events?: { [key: string]: (event: Event) => void };
    items: IContact[];
}

export default class ContactList extends Block<IContactList> {
    render() {
        return this.compile(template, this._props);
    }
}
