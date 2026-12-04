import { windowFrame, windowTitlebar } from '../../components/window/titlebar.ts';

const tmp = `
    <main class="profile window">
        ${windowFrame}
        ${windowTitlebar('profile.txt')}
        <div class="window__body">
            {{{ buttonBackToMessenger }}}
            <div class="profile__fields-wrapper">
                {{{ userAvatar }}}
                {{{ userSettingsForm }}}
                {{{ changePasswordForm }}}

                {{{ buttonSaveUserSettings}}}
                {{{ buttonSavePassword }}}
                {{{ buttonCancel }}}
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
