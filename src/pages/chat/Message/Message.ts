import template from './template.ts';
import Block from '../../../core/Block.ts';
import { IMessage, IMessageAuthor } from './IMessage.ts';
import { renderSmileys } from '../../../utils/smileys.ts';
import { formatMessageTime } from '../../../utils/formatTime.ts';
import { getChatFileUrl } from '../../../api/config.ts';

const formatEdited = (message: IMessage) => (
    message.edited_at ? `edited ${formatMessageTime(message.edited_at)}` : ''
);

export default class Message extends Block {
    // withStatus: the ticks of an own message; Saved Messages has nobody to read it.
    constructor(
        messageInfo: IMessage,
        isResponse: boolean,
        author?: IMessageAuthor,
        withStatus = !isResponse,
    ) {
        super('section', {
            messageInfo,
            contentHtml: renderSmileys(messageInfo.content),
            hasImage: Boolean(messageInfo.file),
            // An encrypted picture is shown once the browser has opened it (showImage).
            imageUrl: messageInfo.file && messageInfo.chat_id && !messageInfo.encrypted
                ? getChatFileUrl(messageInfo.chat_id, messageInfo.file)
                : '',
            timeText: formatMessageTime(messageInfo.time),
            editedText: formatEdited(messageInfo),
            canEdit: !isResponse && !messageInfo.file && !messageInfo.isLocked,
            isResponse,
            author,
            withStatus,
            attr: {
                class: `chat-message${isResponse ? ' chat-message_type_responce' : ''}`,
                'data-message-id': String(messageInfo.id),
            },
        });
    }

    // The message was edited: a new text and the note about it.
    showEdited(messageInfo: IMessage) {
        this.setProps({
            messageInfo,
            contentHtml: renderSmileys(messageInfo.content),
            editedText: formatEdited(messageInfo),
        });
    }

    showImage(url: string) {
        const button = this._element.querySelector('.chat-message__image') as HTMLElement | null;
        const image = button?.querySelector('img');
        if (button && image) {
            button.dataset.full = url;
            image.src = url;
        }
    }

    static scrollToLastMessage() {
        const messagesWrapper = document.querySelector('.chat-window-body__messages-wrapper');
        const lastMessage = messagesWrapper?.lastChild as HTMLElement;
        lastMessage?.scrollIntoView();
    }

    // A new message at the end. "follow" scrolls to it; without it the part
    // of the conversation that is being read stays exactly where it is.
    addMessage(follow = true) {
        const messagesWrapper = document.querySelector('.chat-window-body__messages-wrapper');
        if (!messagesWrapper) {
            return;
        }
        if (follow) {
            messagesWrapper.append(this._element);
            Message.scrollToLastMessage();
            return;
        }
        const body = messagesWrapper.closest('.chat-window-body') as HTMLElement;
        const anchor = [...messagesWrapper.children].find((child) => (
            child.getBoundingClientRect().bottom > body.getBoundingClientRect().top
        ));
        const anchorTop = anchor?.getBoundingClientRect().top ?? 0;
        messagesWrapper.append(this._element);
        if (anchor) {
            body.scrollTop += anchor.getBoundingClientRect().top - anchorTop;
        }
    }

    // History loaded while scrolling up goes above everything shown.
    addOlderMessage() {
        document.querySelector('.chat-window-body__messages-wrapper')?.prepend(this._element);
    }

    render() {
        return this.compile(template, this._props);
    }
}
