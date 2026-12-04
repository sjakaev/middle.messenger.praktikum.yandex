import template from './template.ts';
import Block from '../../../core/Block.ts';
import { IMessage, IMessageAuthor } from './IMessage.ts';
import { renderSmileys } from '../../../utils/smileys.ts';
import { formatMessageTime } from '../../../utils/formatTime.ts';

export default class Message extends Block {
    constructor(messageInfo: IMessage, isResponse: boolean, author?: IMessageAuthor) {
        super('section', {
            messageInfo,
            contentHtml: renderSmileys(messageInfo.content),
            timeText: formatMessageTime(messageInfo.time),
            isResponse,
            author,
            attr: {
                class: `chat-message${isResponse ? ' chat-message_type_responce' : ''}`,
            },
        });
    }

    static scrollToLastMessage() {
        const messagesWrapper = document.querySelector('.chat-window-body__messages-wrapper');
        const lastMessage = messagesWrapper?.lastChild as HTMLElement;
        lastMessage?.scrollIntoView();
    }

    addMessage() {
        const messagesWrapper = document.querySelector('.chat-window-body__messages-wrapper');
        if (messagesWrapper) {
            messagesWrapper.append(this._element);
        }
        Message.scrollToLastMessage();
    }

    // History loaded while scrolling up goes above everything shown.
    addOlderMessage() {
        document.querySelector('.chat-window-body__messages-wrapper')?.prepend(this._element);
    }

    render() {
        return this.compile(template, this._props);
    }
}
