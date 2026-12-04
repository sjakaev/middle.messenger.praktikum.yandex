// Markup shared by every page: a hand-drawn window frame and its title bar.
// Pixel-art pigeon from public/logo.png.
export const LOGO_URL = '/logo.png';

export const windowFrame = '<div class="window__frame"></div>';

export const windowTitlebar = (title: string, iconUrl?: string) => `
    <header class="window__titlebar">
        <span class="window__title">
            ${iconUrl ? `<img class="window__icon" src="${iconUrl}" alt="" />` : ''}${title}
        </span>
        <span class="window__controls" aria-hidden="true">
            <span>–</span><span>□</span><span>×</span>
        </span>
    </header>
`;
