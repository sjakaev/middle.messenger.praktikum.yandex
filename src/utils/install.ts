// Installing the site as an app (PWA).
let installPrompt: any = null;

// Chromium browsers fire this when the app can be installed; keep the event
// to show the install dialog later, from the user's click.
window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    installPrompt = event;
});

export const registerServiceWorker = () => {
    if ('serviceWorker' in navigator) {
        window.addEventListener('load', () => {
            navigator.serviceWorker.register('/sw.js').catch(() => {});
        });
    }
};

export const isInstalled = () => window.matchMedia('(display-mode: standalone)').matches
    || (navigator as any).standalone === true;

// Chrome fires beforeinstallprompt a few seconds after the page has loaded, so
// a quick click can come before it. Give the event a moment to arrive.
const PROMPT_WAIT_MS = 2500;

const waitForPrompt = () => new Promise<void>((resolve) => {
    if (installPrompt || !('onbeforeinstallprompt' in window)) {
        resolve();
        return;
    }
    const timer = setTimeout(resolve, PROMPT_WAIT_MS);
    window.addEventListener('beforeinstallprompt', () => {
        clearTimeout(timer);
        resolve();
    }, { once: true });
});

// Shows the browser's install dialog. False means the browser has none and
// the user has to install the app from the browser menu.
export const installApp = async () => {
    await waitForPrompt();
    if (!installPrompt) {
        return false;
    }
    installPrompt.prompt();
    await installPrompt.userChoice;
    installPrompt = null;
    return true;
};

// The "Share" icon of iOS and macOS, drawn like the rest of the interface.
const SHARE_ICON = `<svg class="install-steps__icon" viewBox="0 0 24 24" aria-label="Share">
    <path d="M12 15V3M7.5 7L12 2.5L16.5 7M6 11H4.5V21.5H19.5V11H18"
        fill="none" stroke="currentColor" stroke-width="2.2"
        stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;

// The install icon Chrome and Edge show at the right end of the address bar.
const INSTALL_ICON = `<svg class="install-steps__icon" viewBox="0 0 24 24" aria-label="Install">
    <path d="M9 4H3.5V16.5H20.5V12.5M8 20.5H16M12 16.5V20.5M16.5 2.5V9.5M13.5 6.8L16.5 9.8L19.5 6.8"
        fill="none" stroke="currentColor" stroke-width="2.2"
        stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;

// Step by step: where "install" hides in browsers without an install dialog.
export const getInstallSteps = () => {
    const agent = navigator.userAgent;
    const isApple = /iPhone|iPad|iPod/.test(agent)
        || (/Macintosh/.test(agent) && navigator.maxTouchPoints > 1);
    const isSafari = /Safari/.test(agent) && !/Chrome|Chromium|Edg|CriOS|FxiOS|OPR/.test(agent);

    if (isApple) {
        // A page opened from another app (a link in a chat) runs in a built-in
        // browser that cannot install anything, and it looks just like Safari.
        return [
            'Opened this page from another app? First tap the compass icon in the '
                + 'toolbar to open it in Safari itself.',
            `In Safari tap the Share button ${SHARE_ICON}.`,
            'Scroll the menu down and tap "Add to Home Screen". '
                + 'Not in the list? Tap "More" or "Edit Actions" at the bottom.',
            'Tap "Add". The pigeon appears among your apps.',
        ];
    }
    if (/Android/.test(agent)) {
        return [
            'Open the browser menu (three dots in the corner).',
            'Tap "Install app" or "Add to Home screen".',
            'Confirm. The pigeon appears among your apps.',
        ];
    }
    if (/Macintosh/.test(agent) && isSafari) {
        return [
            `Click the Share button ${SHARE_ICON} in the Safari toolbar, or open the File menu.`,
            'Choose "Add to Dock".',
            'Click "Add". Kurlik appears in the Dock.',
        ];
    }
    if (/Firefox/.test(agent)) {
        return [
            'Firefox cannot install web apps on a computer.',
            'Open this page in Chrome, Edge or Safari and press "Download App" again.',
        ];
    }
    // Chrome and Edge. They stop offering the install dialog to a site once it
    // has been closed, so the button of the page cannot open it again; the icon
    // in the address bar and the menu keep working.
    return [
        `Click the install icon ${INSTALL_ICON} at the right end of the address bar.`,
        'No icon? Open the browser menu (three dots), then "Cast, save and share" '
            + '→ "Install Kurlik…".',
        'Press "Install". Kurlik opens in its own window and gets an icon.',
    ];
};
