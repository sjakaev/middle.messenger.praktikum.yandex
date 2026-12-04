import { LOGO_URL, windowFrame, windowTitlebar } from '../../components/window/titlebar.ts';

const tmp = `
    <main class="card window">
        ${windowFrame}
        ${windowTitlebar('kurlik.exe', { closable: true })}
        <div class="login window__body">
            <div class="login__brand">
                <img class="login__logo" src="${LOGO_URL}" alt="Kurlik logo" />
                <h1 class="login__title">Kurlik</h1>
            </div>
            <p class="login__tagline">Messages by carrier pigeon. RFC 1149 compliant.</p>
            {{{ loginForm }}}

            <div class="login__footer">
                {{{ link }}}
            </div>
        </div>
    </main>
`;

export default tmp;
