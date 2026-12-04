// Markup shared by every page: a hand-drawn window frame and its title bar.
export const windowFrame = '<div class="window__frame"></div>';

export const windowTitlebar = (title: string) => `
    <header class="window__titlebar">
        <span class="window__title">${title}</span>
        <span class="window__controls" aria-hidden="true">
            <span>–</span><span>□</span><span>×</span>
        </span>
    </header>
`;
