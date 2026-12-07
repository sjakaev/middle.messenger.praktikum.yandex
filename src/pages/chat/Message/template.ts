const tmp = `
    {{#if author}}
        <img class="chat-message__avatar" src="{{author.avatarUrl}}" alt="avatar" />
    {{/if}}
    <div class="chat-message__body">
        {{#if author}}
            <div class="chat-message__author">{{ author.name }}</div>
        {{/if}}
        <div
            class="chat-message__element {{#if isResponse}}chat-message__element_type_responce{{/if}}"
        >
            {{#if hasImage}}
                <button class="chat-message__image" type="button" data-full="{{imageUrl}}"
                    aria-label="Open the photo">
                    <img {{#if imageUrl}}src="{{imageUrl}}"{{/if}} alt="photo" loading="lazy" />
                </button>
            {{/if}}
            {{{ contentHtml }}}
            <span class="chat-message__time">
                {{ timeText }}
                {{#if withStatus}}
                    <svg class="chat-message__status" viewBox="0 0 18 10" aria-label="Sent">
                        <path d="M1 5.5L4 8.5L10 1.5" />
                        <path class="chat-message__status-second" d="M7.5 7.5L8.5 8.5L14.5 1.5" />
                    </svg>
                {{/if}}
            </span>
            {{#if editedText}}
                <span class="chat-message__edited">{{ editedText }}</span>
            {{/if}}
        </div>
    </div>
    <div class="chat-message__actions">
        {{#if canEdit}}
            <button class="chat-message__action" type="button" data-action="edit"
                title="Edit" aria-label="Edit the message">
                <svg viewBox="0 0 20 20"><path d="M3 17L4 12.5L13.5 3L17 6.5L7.5 16L3 17ZM11.5 5L15 8.5" /></svg>
            </button>
        {{/if}}
        <button class="chat-message__action" type="button" data-action="delete"
            title="Delete" aria-label="Delete the message">
            <svg viewBox="0 0 20 20"><path d="M3 5.5L17 5M7.5 5L8 2.5L12.5 2.5L12.5 5M5 5.5L6 17.5L14.5 17L15 5.5M8.5 8.5L9 14M12 8.5L11.5 14" /></svg>
        </button>
    </div>
`;

export default tmp;
