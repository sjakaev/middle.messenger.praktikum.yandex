import Handlebars from 'handlebars';
import { windowFrame } from '../window/titlebar.ts';

// Small windows over the page in the style of the app, instead of the
// browser's alert, confirm and prompt. Each closes by its cross, by Esc or
// by a click outside it; the promise of the opening function then settles.

const escape = (text: string) => Handlebars.escapeExpression(text);

type DialogOptions = {
    title: string;
    bodyHtml: string;
    className?: string;
    // eslint-disable-next-line no-unused-vars
    onOpen?: (dialog: HTMLElement, close: () => void) => void;
    onClose?: () => void;
};

export function openDialog({
    title, bodyHtml, className = '', onOpen, onClose,
}: DialogOptions) {
    const overlay = document.createElement('div');
    overlay.className = 'dialog';
    overlay.innerHTML = `
        <section class="dialog__window window ${escape(className)}" role="dialog"
            aria-label="${escape(title)}">
            ${windowFrame}
            <header class="window__titlebar">
                <span class="window__title">${escape(title)}</span>
                <span class="window__controls">
                    <button class="dialog__close" type="button" aria-label="Close">×</button>
                </span>
            </header>
            <div class="window__body">${bodyHtml}</div>
        </section>
    `;

    const previousFocus = document.activeElement as HTMLElement | null;
    let isOpen = true;
    const close = () => {
        if (!isOpen) {
            return;
        }
        isOpen = false;
        overlay.remove();
        document.removeEventListener('keydown', closeOnEscape);
        previousFocus?.focus?.();
        onClose?.();
    };
    function closeOnEscape(event: KeyboardEvent) {
        if (event.key === 'Escape') {
            close();
        }
    }
    overlay.addEventListener('click', (event) => {
        const target = event.target as HTMLElement;
        if (target === overlay || target.closest('.dialog__close')) {
            close();
        }
    });
    document.addEventListener('keydown', closeOnEscape);
    document.body.append(overlay);
    onOpen?.(overlay, close);
    return close;
}

// A picture of a chat at full size.
export const showPhoto = (url: string) => openDialog({
    title: 'photo.jpg',
    className: 'dialog__window_photo',
    bodyHtml: `
        <a class="dialog__photo-link" href="${escape(url)}" target="_blank" rel="noopener">
            <img class="dialog__photo" src="${escape(url)}" alt="photo" />
        </a>
    `,
});

// A message with an OK button.
export const showMessage = (title: string, text: string) => new Promise<void>((resolve) => {
    openDialog({
        title,
        bodyHtml: `
            <p class="dialog__text">${escape(text)}</p>
            <div class="dialog__actions">
                <button class="btn dialog__button" type="button" data-action="ok">OK</button>
            </div>
        `,
        onOpen: (dialog, close) => {
            const ok = dialog.querySelector('[data-action="ok"]') as HTMLButtonElement;
            ok.addEventListener('click', close);
            ok.focus();
        },
        onClose: resolve,
    });
});

// Shows the reason the server gave, or a general text.
export const showError = (error: any, fallback = 'Something went wrong') => showMessage(
    'error.txt',
    error?.reason || error?.message || fallback,
);

type ChoiceOptions = {
    title: string;
    text: string;
    choices: { value: string, text: string, isDanger?: boolean }[];
};

// A question with one or more answers; null when none was picked.
export const chooseAction = ({ title, text, choices }: ChoiceOptions) => (
    new Promise<string | null>((resolve) => {
        let answer: string | null = null;
        const buttons = choices.map((choice) => `
            <button class="btn dialog__button${choice.isDanger ? ' dialog__button_danger' : ''}"
                type="button" data-value="${escape(choice.value)}">${escape(choice.text)}</button>
        `);
        openDialog({
            title,
            className: choices.length > 1 ? 'dialog__window_choices' : '',
            bodyHtml: `
                <p class="dialog__text">${escape(text)}</p>
                <div class="dialog__actions">
                    <button class="btn dialog__button dialog__button_secondary" type="button"
                        data-action="cancel">Cancel</button>
                    ${buttons.join('')}
                </div>
            `,
            onOpen: (dialog, close) => {
                dialog.querySelector('[data-action="cancel"]')!.addEventListener('click', close);
                const choiceButtons = dialog.querySelectorAll<HTMLElement>('[data-value]');
                choiceButtons.forEach((button) => button.addEventListener('click', () => {
                    answer = button.dataset.value!;
                    close();
                }));
                choiceButtons[0].focus();
            },
            onClose: () => resolve(answer),
        });
    })
);

type ConfirmOptions = {
    title: string;
    text: string;
    okText: string;
    isDanger?: boolean;
};

// A question with a yes and a no; true only for the yes.
export const confirmAction = async ({
    title, text, okText, isDanger,
}: ConfirmOptions) => await chooseAction({
    title, text, choices: [{ value: 'ok', text: okText, isDanger }],
}) !== null;

type AskTextOptions = {
    title: string;
    label: string;
    okText: string;
    value?: string;
    placeholder?: string;
    maxLength?: number;
};

// One line of text; null when the window was closed without an answer.
export const askText = ({
    title, label, okText, value = '', placeholder = '', maxLength = 100,
}: AskTextOptions) => new Promise<string | null>((resolve) => {
    let answer: string | null = null;
    openDialog({
        title,
        bodyHtml: `
            <form class="dialog__form">
                <label class="dialog__label" for="dialog-input">${escape(label)}</label>
                <input class="input__item dialog__input" id="dialog-input" type="text"
                    value="${escape(value)}" placeholder="${escape(placeholder)}"
                    autocomplete="off" maxlength="${maxLength}" />
                <div class="dialog__actions">
                    <button class="btn dialog__button dialog__button_secondary" type="button"
                        data-action="cancel">Cancel</button>
                    <button class="btn dialog__button" type="submit">${escape(okText)}</button>
                </div>
            </form>
        `,
        onOpen: (dialog, close) => {
            const input = dialog.querySelector('.dialog__input') as HTMLInputElement;
            dialog.querySelector('[data-action="cancel"]')!.addEventListener('click', close);
            dialog.querySelector('form')!.addEventListener('submit', (event) => {
                event.preventDefault();
                const text = input.value.trim();
                if (!text) {
                    input.focus();
                    return;
                }
                answer = text;
                close();
            });
            input.focus();
            input.select();
        },
        onClose: () => resolve(answer),
    });
});
