import { windowFrame, windowTitlebar } from '../../components/window/titlebar.ts';

const tmp = `
    <main class="profile window{{#if isMaximized}} window_maximized{{/if}}">
        ${windowFrame}
        ${windowTitlebar('profile.txt', { maximizable: true, closable: true })}
        <div class="window__body">
            {{{ buttonBackToMessenger }}}
            <div class="profile__fields-wrapper">
                {{{ userAvatar }}}
                {{{ userSettingsForm }}}
                {{{ changePasswordForm }}}

                {{{ buttonSaveUserSettings}}}
                {{{ buttonSavePassword }}}
                {{{ buttonCancel }}}

                <label class="profile__setting">
                    <input
                        class="profile__setting-input profile__sound-toggle"
                        type="checkbox"
                        {{#if isSoundOn}}checked{{/if}}
                    />
                    <span class="profile__setting-box" aria-hidden="true"></span>
                    Sound for new messages
                </label>
            </div>

            <div class="profile__buttons-wrapper">
                {{{ buttonChangeData }}}
                {{{ buttonChangePassword}}}
                {{{ buttonLogOut }}}
            </div>
        </div>
    </main>
`;

export default tmp;
