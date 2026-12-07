import template from './template.ts';
import Block from '../../../core/Block.ts';
import arrowRightIcon from '../../../assets/arrow-right.svg';
import {
    Input,
    Button,
    Form,
} from '../../../components/index.ts';
import { sendMessage, notifyTyping, sendImages } from '../utils.ts';
import FileAttach from '../FileAttach/FileAttach.ts';
import '../FileAttach/fileAttach.scss';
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

// A picture pasted into the message field (a screenshot, a copied image).
function sendPastedImages(event: ClipboardEvent) {
    const files = [...(event.clipboardData?.files ?? [])]
        .filter((file) => file.type.startsWith('image/'));
    if (files.length) {
        event.preventDefault();
        sendImages(files);
    }
}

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
        paste: (event: Event) => sendPastedImages(event as ClipboardEvent),
    },
});

export const submitMessage = (event: Event) => {
    event.preventDefault();
    const messageInputItem = inputSendMessage._element.querySelector('[name="message"]');

    // A message that could not be sent comes back, before what was typed since.
    const giveBack = (text: string) => {
        messageInputItem.value = [text, messageInputItem.value].filter(Boolean).join(' ');
        messageInputItem.setAttribute('value', messageInputItem.value);
    };

    if (sendMessage(messageInputItem.value, giveBack)) {
        messageInputItem.value = '';
        messageInputItem.setAttribute('value', '');
    }
};

const fileAttach = new FileAttach(sendImages);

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
    fileAttach,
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
