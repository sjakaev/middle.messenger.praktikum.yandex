const tmp = `
    {{#each items}}
        <div
            class="chat-list__item{{#if isActive}} chat-list__item_active{{/if}}"
            data-id="{{id}}"
            data-direct="true"
        >
            <div class="chat-list__item-first-column">
                <img class="chat-list__item-avatar" src="{{avatarUrl}}" alt="avatar" />
                {{#if unread_count}}
                <div class="chat-list__item-unread-count">{{ unreadText }}</div>
                {{/if}}
            </div>
            <div class="chat-list__item-second-column">
                <div class="chat-list__item-name">{{ title }}</div>
                <div class="chat-list__item-last-message">{{ lastMessage }}</div>
            </div>
            <div class="chat-list__item-third-column">
                <div class="chat-list__item-time">{{ lastMessageTime }}</div>
            </div>
        </div>
    {{else}}
        <p class="chat-list__empty">No contacts yet</p>
    {{/each}}
`;

export default tmp;
