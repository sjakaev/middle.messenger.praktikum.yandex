// Sounds of the messenger. They are off until turned on in the profile; the
// choice belongs to the device, so it is kept in the browser.
const SOUND_KEY = 'kurlik-sound';
// Several messages at once make one sound.
const MIN_GAP_MS = 1500;

let context: AudioContext | null = null;
let lastPlayedAt = 0;

export const isSoundOn = () => {
    try {
        return localStorage.getItem(SOUND_KEY) === 'on';
    } catch {
        return false;
    }
};

// Browsers start audio only after the person has clicked or typed on the page.
const getContext = () => {
    if (!context) {
        context = new AudioContext();
    }
    if (context.state === 'suspended') {
        context.resume().catch(() => {});
    }
    return context;
};

// "Kur-lik": two short soft notes, the second one higher, like a pigeon's coo.
const NOTES = [
    {
        start: 0, length: 0.12, from: 420, to: 370,
    },
    {
        start: 0.14, length: 0.16, from: 560, to: 620,
    },
];

const playKurlik = () => {
    const audio = getContext();
    const now = audio.currentTime;
    NOTES.forEach((note) => {
        const oscillator = audio.createOscillator();
        const volume = audio.createGain();
        oscillator.type = 'triangle';
        oscillator.frequency.setValueAtTime(note.from, now + note.start);
        oscillator.frequency.linearRampToValueAtTime(note.to, now + note.start + note.length);
        volume.gain.setValueAtTime(0, now + note.start);
        volume.gain.linearRampToValueAtTime(0.18, now + note.start + 0.015);
        volume.gain.exponentialRampToValueAtTime(0.001, now + note.start + note.length);
        oscillator.connect(volume).connect(audio.destination);
        oscillator.start(now + note.start);
        oscillator.stop(now + note.start + note.length + 0.02);
    });
};

export const playIncomingSound = () => {
    const now = Date.now();
    if (!isSoundOn() || now - lastPlayedAt < MIN_GAP_MS) {
        return;
    }
    lastPlayedAt = now;
    try {
        playKurlik();
    } catch {
        // no audio on this device
    }
};

// Called from the click on the setting: it also lets the browser play sound.
export const setSoundOn = (isOn: boolean) => {
    try {
        localStorage.setItem(SOUND_KEY, isOn ? 'on' : 'off');
    } catch {
        // private mode: the setting lasts until the page is closed
    }
    if (isOn) {
        lastPlayedAt = 0;
        playIncomingSound();
    }
};

// Wake the audio up on the first interaction, so a later message can be heard.
if (typeof document !== 'undefined') {
    document.addEventListener('pointerdown', () => {
        if (isSoundOn()) {
            getContext();
        }
    }, { once: true });
}
