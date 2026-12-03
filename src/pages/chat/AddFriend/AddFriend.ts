import Block from '../../../core/Block.ts';
import template from './template.ts';

export interface IAddFriendProps {
    value?: string;
    error?: string;
    attr?: { [key: string]: string };
    // eslint-disable-next-line no-unused-vars
    events?: { [key: string]: (event: Event) => void };
}

export default class AddFriend extends Block<IAddFriendProps> {
    // eslint-disable-next-line no-unused-vars
    constructor(onAdd: (login: string, form: AddFriend) => void) {
        super('form', {
            value: '',
            error: '',
            attr: {
                class: 'add-friend',
            },
            events: {
                submit: (event: Event) => {
                    event.preventDefault();
                    const input = (event.currentTarget as HTMLFormElement)
                        .querySelector('.add-friend__input') as HTMLInputElement;
                    const login = input.value.trim();
                    if (login) {
                        onAdd(login, this);
                    }
                },
            },
        });
    }

    render() {
        return this.compile(template, this._props);
    }
}
