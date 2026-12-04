import { windowFrame, windowTitlebar } from '../../components/window/titlebar.ts';

const tmp = `
    <main class="card window">
        ${windowFrame}
        ${windowTitlebar('error.txt')}
        <div class="window__body">
            {{{ errorInfo }}}
            {{{ backToChatsLink }}}
        </div>
    </main>
`;

export default tmp;
