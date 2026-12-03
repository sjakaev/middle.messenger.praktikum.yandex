const tmp = `
    {{#each items}}
        <div class="chat-list__item{{#if isActive}} chat-list__item_active{{/if}}" data-id="{{id}}">
        <div class="chat-list__item-first-column">
            {{#if avatarUrl}}
            <img class="chat-list__item-avatar" src="{{avatarUrl}}" alt="avatar" />
            {{else}}
                <div class="chat-list__item-avatar"></div>
            {{/if}}
                {{#if unread_count}}
                <div class="chat-list__item-unread-count">{{ unreadText }}</div>
                {{/if}}
        </div>
        <div class="chat-list__item-second-column">
            <div class="chat-list__item-name">{{ title }} (id: {{id}})</div>
            <div class="chat-list__item-last-message">{{ last_message.content }}</div>
        </div>

        <div class="chat-list__item-third-column">
            <div class="chat-list__item-time">{{ lastMessageTime }}</div>
        </div>
    </div>
    {{/each}}
`;

export default tmp;
