import { windowFrame, windowTitlebar } from '../../components/window/titlebar.ts';

const tmp = `<main class="card window">
    ${windowFrame}
    ${windowTitlebar('sign-up.exe', { closable: true })}
    <div class="register window__body">
        <h1 class="register__title">Registration</h1>
        {{{ registerForm}}}
        <div class="register__footer">
            {{{ authLink }}}
        </div>
    </div>
</main>`;

export default tmp;
