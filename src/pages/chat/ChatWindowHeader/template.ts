const tmp = `
    <div class="chat-window-header">
        <div class="chat-window-header__info">
        <button class="chat-window-header__back" type="button" aria-label="Back to chats">←</button>
        {{#if isDirect}}
            <img class="chat-window-header__avatar" src="{{avatarUrl}}" alt="avatar" />
        {{else}}
            <label class="chat-window-header__avatar-label" title="Change chat avatar">
                {{#if avatarUrl}}
                    <img class="chat-window-header__avatar" src="{{avatarUrl}}" alt="avatar" />
                {{else}}
                    <span class="chat-window-header__avatar">+</span>
                {{/if}}
                <input class="chat-window-header__avatar-input" type="file" accept="image/*" />
            </label>
        {{/if}}
        <div class="chat-window-header__title-wrapper">
            <p class="chat-window-header__title">
                {{ chatName }}
            </p>
            {{#if subtitle}}
            <p class="chat-window-header__users">{{ subtitle }}</p>
            {{/if}}
            {{#unless isDirect}}
            <p class="chat-window-header__users">
                users: {{ usersFormattedString }} · not encrypted
            </p>
            {{/unless}}
        </div>
        </div>
        {{#unless isDirect}}
        {{{ userSettingsButton }}}
        <div class="chat-window-header__settings-wrapper">
            {{{ addUsersButton }}}
            {{{ deleteUsersButton }}}
            {{{ renameChatButton }}}
            {{#if isCreator}}
                {{{ deleteChatButton }}}
            {{/if}}
        </div>
        {{/unless}}
    </div>
`;

export default tmp;
