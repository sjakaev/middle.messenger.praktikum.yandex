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

// Shows the browser's install dialog. False means the browser has none and
// the user has to install the app from the browser menu.
export const installApp = async () => {
    if (!installPrompt) {
        return false;
    }
    installPrompt.prompt();
    await installPrompt.userChoice;
    installPrompt = null;
    return true;
};

// Where "install" hides in browsers without an install dialog.
export const getInstallHint = () => {
    const agent = navigator.userAgent;
    if (/iPhone|iPad|iPod/.test(agent)) {
        return 'Tap the Share button in Safari, then choose "Add to Home Screen".';
    }
    if (/Android/.test(agent)) {
        return 'Open the browser menu and choose "Install app" or "Add to Home screen".';
    }
    if (/Macintosh/.test(agent) && /Safari/.test(agent) && !/Chrome|Chromium|Edg/.test(agent)) {
        return 'In Safari open the File menu and choose "Add to Dock".';
    }
    return 'Open the browser menu and choose "Install Kurlik". In Chrome and Edge there is '
        + 'also an install icon at the right end of the address bar.';
};
