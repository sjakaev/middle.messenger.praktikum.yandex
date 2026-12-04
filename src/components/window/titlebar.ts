// Markup shared by every page: a hand-drawn window frame and its title bar.
// Pixel-art pigeon from public/logo.png.
export const LOGO_URL = '/logo.png';

export const windowFrame = '<div class="window__frame"></div>';

type TitlebarOptions = {
    iconUrl?: string;
    // The cross becomes a real button; the page decides what closing means.
    closable?: boolean;
};

export const CLOSE_BUTTON = 'window__close';

export const windowTitlebar = (title: string, { iconUrl, closable }: TitlebarOptions = {}) => `
    <header class="window__titlebar">
        <span class="window__title">
            ${iconUrl ? `<img class="window__icon" src="${iconUrl}" alt="" />` : ''}${title}
        </span>
        <span class="window__controls">
            ${closable
        // A window that really closes shows only the button that works.
        ? `<button class="${CLOSE_BUTTON}" type="button" aria-label="Close">×</button>`
        : '<span aria-hidden="true">–</span><span aria-hidden="true">□</span>'
            + '<span aria-hidden="true">×</span>'}
        </span>
    </header>
`;

// For the "events" of a page: true when the click was on the cross of its window.
export const isCloseClick = (event: Event) => Boolean(
    (event.target as HTMLElement).closest(`.${CLOSE_BUTTON}`),
);
