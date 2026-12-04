import template from './template.ts';
import Block from '../../../core/Block.ts';
import arrowRightIcon from '../../../assets/arrow-right.svg';
import {
    Input,
    Button,
    Form,
} from '../../../components/index.ts';
import { sendMessage, notifyTyping } from '../utils.ts';
import SmileyPicker from '../SmileyPicker/SmileyPicker.ts';
import '../SmileyPicker/smileyPicker.scss';

export interface IMessageSendFormProps {
    messageSendForm: Form;
    attr?: { [key: string]: string };
}

const setAttributeValue = (event: Event) => {
    const target = event.target as HTMLInputElement;
    const newValue = target.value;
    const inputElement = event.target as HTMLInputElement;
    inputElement?.setAttribute('value', newValue);
    if (newValue) {
        notifyTyping();
    }
};

const inputSendMessage: any = new Input('div', {
    value: '',
    name: 'message',
    type: 'text',
    class: 'message-send-form__message-input',
    placeholder: 'Your message',
    attr: {
        class: 'message-send-form__message-input-wrapper',
        type: 'submit',
    },
    events: {
        input: setAttributeValue,
    },
});

export const submitMessage = (event: Event) => {
    event.preventDefault();
    const messageInputItem = inputSendMessage._element.querySelector('[name="message"]');

    if (sendMessage(messageInputItem.value)) {
        messageInputItem.value = '';
        messageInputItem.setAttribute('value', '');
    }
};

// A smiley is sent right away, like a sticker.
const smileyPicker = new SmileyPicker((code) => sendMessage(code));

const buttonSendMessage: any = new Button('button', {
    text: '',
    icon: `${arrowRightIcon}`,
    alt: 'Send message',
    attr: {
        class: 'message-send-form__send-button',
        type: 'submit',
    },
});

const messageSendForm = new Form('form', {
    inputSendMessage,
    smileyPicker,
    buttonSendMessage,
    events: {
        submit: submitMessage,
    },
    attr: {
        id: 'message-send-form',
        name: 'message',
        class: 'message-send-form',
    },
});

export default class MessageSendForm extends Block<IMessageSendFormProps> {
    constructor() {
        super('div', {
            messageSendForm,
            attr: {
                class: 'chat__window-footer',
            },
        });
    }
    render() {
        return this.compile(template, this._props);
    }
}
