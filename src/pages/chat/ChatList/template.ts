const tmp = `
    {{#each items}}
        <div class="chat-list__item" data-id="{{id}}">
        <div class="chat-list__item-first-column">
            {{#if avatarUrl}}
            <img class="chat-list__item-avatar" src="{{avatarUrl}}" alt="avatar" />
            {{else}}
                <div class="chat-list__item-avatar"></div>
            {{/if}}

        </div>
        <div class="chat-list__item-second-column">
            <div class="chat-list__item-name">{{ title }} (id: {{id}})</div>
            <div class="chat-list__item-last-message">{{ last_message.content }}</div>
        </div>

        <div class="chat-list__item-third-column">
            <div class="chat-list__item-time">{{ lastMessageTime }}</div>
            {{#if unread_count}}
            <div class="chat-list__item-unread-count">{{ unread_count }}</div>
            {{/if}}
        </div>
    </div>
    {{/each}}
`;

export default tmp;
