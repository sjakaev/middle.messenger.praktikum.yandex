const tmp = `
    <main class="chat">
        <div class="chat__wrapper">
            <div class="chat__sidebar">
                <div class="chat__user-settings">
                    {{{ userSettingsButton }}}
                </div>
                {{{ addFriend }}}
                <h2 class="chat__section-title">Contacts</h2>
                {{{ contactList }}}
                <h2 class="chat__section-title">Group chats</h2>
                {{{ chatList }}}
                {{{ buttonCreateNewChat }}}
                {{{ buttonDeleteChat }}}
            </div>
            <div class="chat__window">
            {{#if activeChat}}
                {{{ chatWindowHeader }}}
                {{{ chatWindowBody }}}
                {{{ messageSendForm }}}
            {{else}}
                <p class="chat__default-text ">Select a contact or a chat to send a message</p>
            {{/if}}
            </div>
        </div>
    </main>
`;

export default tmp;
