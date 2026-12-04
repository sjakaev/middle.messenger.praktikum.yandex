import { windowFrame, windowTitlebar } from '../../components/window/titlebar.ts';

const tmp = `
    <main class="card window">
        ${windowFrame}
        ${windowTitlebar('login.exe')}
        <div class="login window__body">
            <h1 class="login__title">Say hi!</h1>
            {{{ loginForm }}}

            <div class="login__footer">
                {{{ link }}}
            </div>
        </div>
    </main>
`;

export default tmp;
