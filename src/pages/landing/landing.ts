import Block from '../../core/Block.ts';
import Router from '../../core/Router.ts';
import template from './template.ts';
import authApi from '../../api/authApi.ts';
import { Button } from '../../components/index.ts';
import { windowFrame } from '../../components/window/titlebar.ts';
import { installApp, getInstallSteps, isInstalled } from '../../utils/install.ts';

interface ILandingPageProps {
    primaryButton: Button;
    secondaryButton: Button;
    // eslint-disable-next-line no-unused-vars
    events?: { [key: string]: (event: Event) => void };
}

const PIGEON = 'landing__pigeon';
const ENVELOPE_URL = '/landing/envelope.webp';

// One sprite sheet (public/landing/pigeon.webp) holds every frame, so the picture
// never has to be swapped: 18 frames of the drop, then 9 frames of a blink.
const SPRITE_FRAMES = 27;
const DROP = { first: 0, count: 18, fps: 12 };
const BLINK = { first: 18, count: 9, fps: 24 };
// From this frame on the sprite shows the bird alone, and a separate image of
// the envelope takes over from the same spot and falls off the screen.
const ENVELOPE_HANDOFF_FRAME = 15;
const ENVELOPE_BOX = {
    left: 75, top: 239, width: 80, height: 60,
};
const ENVELOPE_SPEED = 270; // px per second, as in the video
const ENVELOPE_GRAVITY = 60; // px per second squared: paper falls almost evenly
const ENVELOPE_SWAY = { width: 22, tilt: 14, perSecond: 1.1 }; // px, degrees, swings

type PigeonState = 'holding' | 'busy' | 'standing';
let pigeonState: PigeonState = 'holding';
let envelope: HTMLImageElement | null = null;

const showFrame = (pigeon: HTMLElement, frame: number) => {
    // eslint-disable-next-line no-param-reassign
    pigeon.style.backgroundPositionX = `${(frame / (SPRITE_FRAMES - 1)) * 100}%`;
};

// Plays frames of the sprite; onFrame runs in the same paint as the frame it gets.
const playFrames = (
    pigeon: HTMLElement,
    clip: { first: number, count: number, fps: number },
    // eslint-disable-next-line no-unused-vars
    onFrame?: (frame: number) => void,
) => {
    const startedAt = performance.now();
    let shown = -1;
    pigeonState = 'busy';

    const tick = (now: number) => {
        const index = Math.min(
            Math.floor(((now - startedAt) / 1000) * clip.fps),
            clip.count - 1,
        );
        if (index !== shown) {
            shown = index;
            showFrame(pigeon, clip.first + index);
            onFrame?.(clip.first + index);
        }
        if (index < clip.count - 1) {
            requestAnimationFrame(tick);
        } else {
            pigeonState = 'standing';
        }
    };
    requestAnimationFrame(tick);
};

// The envelope waits in the page, already decoded, so it shows up without a blink.
const prepareEnvelope = () => {
    envelope?.remove();
    envelope = document.createElement('img');
    envelope.src = ENVELOPE_URL;
    envelope.alt = '';
    envelope.title = 'Catch it!';
    envelope.className = 'landing-envelope';
    envelope.style.width = `${ENVELOPE_BOX.width}px`;
    envelope.style.height = `${ENVELOPE_BOX.height}px`;
    document.body.append(envelope);
    envelope.decode().catch(() => {});
};

// Mail that never arrived, because the pigeon dropped it.
const LETTERS = [
    {
        to: 'Dear Romeo,',
        text: 'Quick heads-up: the potion is NOT lethal. I am just taking a very long nap. '
            + 'Please do not do anything dramatic.',
        from: 'Yours, Juliet',
    },
    {
        to: 'To the people of Troy,',
        text: 'About that big wooden horse outside your gates: do NOT bring it inside. '
            + 'Seriously. It is full of Greeks.',
        from: 'A friend',
    },
    {
        to: 'Dear Captain of the Titanic,',
        text: 'There is an iceberg right ahead of you. Maybe slow down a little? '
            + 'No rush, the band can keep playing.',
        from: 'The lookout',
    },
    {
        to: 'Dear Caesar,',
        text: 'I would skip the Senate on March 15. Stay home, have a salad. '
            + 'Also, keep an eye on Brutus.',
        from: 'Your soothsayer',
    },
];

// A small window over the page; closes by its cross, Esc or a click outside.
const openPopup = (title: string, bodyHtml: string) => {
    const popup = document.createElement('div');
    popup.className = 'landing-letter';
    popup.innerHTML = `
        <section class="landing-letter__window window" role="dialog" aria-label="${title}">
            ${windowFrame}
            <header class="window__titlebar">
                <span class="window__title">${title}</span>
                <span class="window__controls">
                    <button class="landing-letter__close" type="button" aria-label="Close">×</button>
                </span>
            </header>
            <div class="window__body">${bodyHtml}</div>
        </section>
    `;

    const close = () => {
        popup.remove();
        document.removeEventListener('keydown', closeOnEscape);
    };
    function closeOnEscape(event: KeyboardEvent) {
        if (event.key === 'Escape') {
            close();
        }
    }
    popup.addEventListener('click', (event) => {
        const target = event.target as HTMLElement;
        if (target === popup || target.closest('.landing-letter__close')) {
            close();
        }
    });
    document.addEventListener('keydown', closeOnEscape);
    document.body.append(popup);
};

const openLetter = () => {
    const letter = LETTERS[Math.floor(Math.random() * LETTERS.length)];
    openPopup('letter.txt', `
        <p class="landing-letter__to">${letter.to}</p>
        <p class="landing-letter__text">${letter.text}</p>
        <p class="landing-letter__from">${letter.from}</p>
    `);
};

// The browser's own install dialog, or the steps to install without one.
const handleDownloadClick = async () => {
    if (!await installApp()) {
        const steps = getInstallSteps().map((step) => `<li>${step}</li>`).join('');
        openPopup('install.txt', `
            <p class="landing-letter__to">Install Kurlik</p>
            <ol class="install-steps">${steps}</ol>
        `);
    }
};

const dropEnvelope = (pigeon: HTMLElement) => {
    const falling = envelope;
    if (!falling) {
        return;
    }
    envelope = null;
    const origin = pigeon.getBoundingClientRect();
    const startTop = origin.top + ENVELOPE_BOX.top;
    falling.style.left = `${origin.left + ENVELOPE_BOX.left}px`;
    falling.style.top = `${startTop}px`;
    falling.classList.add('landing-envelope_falling');

    // Catch the envelope before it leaves the screen to read the letter.
    let isCaught = false;
    falling.addEventListener('click', () => {
        isCaught = true;
        falling.remove();
        openLetter();
    });

    const startedAt = performance.now();
    const fall = (now: number) => {
        if (isCaught) {
            return;
        }
        const seconds = (now - startedAt) / 1000;
        const offset = ENVELOPE_SPEED * seconds + (ENVELOPE_GRAVITY * seconds ** 2) / 2;
        if (startTop + offset > window.innerHeight + ENVELOPE_BOX.height) {
            falling.remove();
            return;
        }
        // It flutters from side to side like a sheet of paper.
        const swing = Math.sin(seconds * ENVELOPE_SWAY.perSecond * 2 * Math.PI);
        falling.style.transform = `translate(${ENVELOPE_SWAY.width * swing}px, ${offset}px) `
            + `rotate(${ENVELOPE_SWAY.tilt * swing}deg)`;
        requestAnimationFrame(fall);
    };
    fall(startedAt);
};

// The pigeon drops its envelope on the first click and blinks on the next ones.
const handlePigeonClick = (event: Event) => {
    const pigeon = (event.target as HTMLElement).closest(`.${PIGEON}`) as HTMLElement;
    if (!pigeon || pigeonState === 'busy') {
        return;
    }
    if (pigeonState === 'standing') {
        playFrames(pigeon, BLINK);
        return;
    }
    playFrames(pigeon, DROP, (frame) => {
        if (frame === ENVELOPE_HANDOFF_FRAME) {
            dropEnvelope(pigeon);
        }
    });
};

// The messenger's title bar leads here; the page then must not bounce the
// signed-in user straight back.
let cameFromMessenger = false;

export const showLanding = () => {
    cameFromMessenger = true;
    Router.go('/');
};

const makeButton = (text: string, onClick: () => void) => new Button('button', {
    text,
    attr: {
        class: 'btn landing__button',
        type: 'button',
    },
    events: {
        click: onClick,
    },
});

export default class LandingPage extends Block<ILandingPageProps> {
    constructor() {
        // Somebody who came from the messenger is signed in: no sign-in form for them.
        const backToMessenger = cameFromMessenger;

        // On the site the page offers the app and the web version. Inside the
        // installed app both make no sense: there it is the way in.
        const [primaryButton, secondaryButton] = isInstalled()
            ? [
                makeButton('Sign in', () => Router.go(backToMessenger ? '/messenger' : '/sign-in')),
                makeButton('Sign up', () => Router.go('/sign-up')),
            ]
            : [
                makeButton('Download App', handleDownloadClick),
                makeButton('Web Version', () => Router.go(backToMessenger ? '/messenger' : '/sign-in')),
            ];

        super('section', {
            primaryButton,
            secondaryButton,
            events: {
                click: handlePigeonClick,
            },
        });

        pigeonState = 'holding';
        prepareEnvelope();

        // Signed-in users go straight to their chats, unless they came here
        // from the messenger on purpose.
        if (cameFromMessenger) {
            cameFromMessenger = false;
            return;
        }
        authApi.getUser()
            .then(() => {
                if (window.location.pathname === '/') {
                    Router.go('/messenger');
                }
            })
            .catch(() => {});
    }

    render() {
        return this.compile(template, this._props);
    }
}
