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
        </div>
    </div>
`;

export default tmp;
