// Markup shared by every page: a hand-drawn window frame and its title bar.
// Pixel-art pigeon from public/logo.png.
export const LOGO_URL = '/logo.png';

export const windowFrame = '<div class="window__frame"></div>';

type TitlebarOptions = {
    iconUrl?: string;
    // The icon and the name become a button that leads to the first page.
    homeLink?: boolean;
    // The square becomes a real button; "isMaximized" of the page picks its sign.
    maximizable?: boolean;
    // The cross becomes a real button; the page decides what closing means.
    closable?: boolean;
};

const HOME_BUTTON = 'window__home';
const MAXIMIZE_BUTTON = 'window__maximize';
const CLOSE_BUTTON = 'window__close';

const DECORATIVE_CONTROLS = '<span aria-hidden="true">–</span><span aria-hidden="true">□</span>'
    + '<span aria-hidden="true">×</span>';

export const windowTitlebar = (title: string, options: TitlebarOptions = {}) => {
    const {
        iconUrl, homeLink, maximizable, closable,
    } = options;
    const name = `${iconUrl ? `<img class="window__icon" src="${iconUrl}" alt="" />` : ''}${title}`;
    // A window with working buttons shows only the buttons that work.
    const controls = [
        maximizable && `<button class="${MAXIMIZE_BUTTON}" type="button"
            aria-label="Full window">{{#if isMaximized}}❐{{else}}□{{/if}}</button>`,
        closable && `<button class="${CLOSE_BUTTON}" type="button" aria-label="Close">×</button>`,
    ].filter(Boolean).join('');

    return `
        <header class="window__titlebar">
            ${homeLink
        ? `<button class="window__title ${HOME_BUTTON}" type="button"
            aria-label="Kurlik home page">${name}</button>`
        : `<span class="window__title">${name}</span>`}
            <span class="window__controls">${controls || DECORATIVE_CONTROLS}</span>
        </header>
    `;
};

// For the "events" of a page: which button of its title bar was clicked.
const isClickOn = (event: Event, className: string) => Boolean(
    (event.target as HTMLElement).closest(`.${className}`),
);

export const isCloseClick = (event: Event) => isClickOn(event, CLOSE_BUTTON);
export const isMaximizeClick = (event: Event) => isClickOn(event, MAXIMIZE_BUTTON);
export const isHomeClick = (event: Event) => isClickOn(event, HOME_BUTTON);
