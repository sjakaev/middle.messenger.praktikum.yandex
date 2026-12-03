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
            {{ messageInfo.content }}
            <span class="chat-message__time">{{ timeText }}</span>
        </div>
    </div>
`;

export default tmp;
