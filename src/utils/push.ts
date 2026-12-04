import pushApi from '../api/pushApi.ts';

// Notifications about new messages (Web Push). On iPhone they exist only in
// the app installed to the Home Screen, in a plain Safari tab there is no API.
const isSupported = () => 'serviceWorker' in navigator
    && 'PushManager' in window
    && 'Notification' in window;

// The push services want the server key as bytes, the server gives base64url.
const toBytes = (base64Url: string) => {
    const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
    return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
};

const subscribe = async () => {
    const registration = await navigator.serviceWorker.ready;
    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
        const response: any = await pushApi.getKey();
        subscription = await registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: toBytes(response.response.key),
        });
    }
    await pushApi.subscribe(subscription.toJSON());
};

// True when the user still has to be asked: show the button.
export const shouldOfferNotifications = () => isSupported() && Notification.permission === 'default';

// Already allowed earlier: make sure the server knows this device and user.
export const syncNotifications = () => {
    if (isSupported() && Notification.permission === 'granted') {
        subscribe().catch(() => {});
    }
};

// Asks for the permission; has to be called from a click.
export const enableNotifications = async () => {
    if (!isSupported() || await Notification.requestPermission() !== 'granted') {
        return false;
    }
    await subscribe();
    return true;
};

// On logout: this device must stop getting the messages of that user.
export const disableNotifications = async () => {
    if (!isSupported()) {
        return;
    }
    try {
        const registration = await navigator.serviceWorker.getRegistration();
        const subscription = await registration?.pushManager.getSubscription();
        if (subscription) {
            await pushApi.unsubscribe({ endpoint: subscription.endpoint });
            await subscription.unsubscribe();
        }
    } catch (error) {
        // eslint-disable-next-line
        console.log('error: ', error);
    }
};
