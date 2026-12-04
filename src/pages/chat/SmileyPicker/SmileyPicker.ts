import Block from '../../../core/Block.ts';
import template from './template.ts';
import { SMILEYS_COUNT, getSmileyCode, getSmileyUrl } from '../../../utils/smileys.ts';

const OPEN_CLASS = 'smiley-picker_open';

export interface ISmileyPickerProps {
    smileys: { code: string; url: string }[];
    toggleUrl: string;
    attr?: { [key: string]: string };
    // eslint-disable-next-line no-unused-vars
    events?: { [key: string]: (event: Event) => void };
}

export default class SmileyPicker extends Block<ISmileyPickerProps> {
    // eslint-disable-next-line no-unused-vars
    constructor(onPick: (code: string) => void) {
        super('div', {
            smileys: Array.from({ length: SMILEYS_COUNT }, (_, index) => ({
                code: getSmileyCode(index + 1),
                url: getSmileyUrl(index + 1),
            })),
            toggleUrl: getSmileyUrl(1),
            attr: {
                class: 'smiley-picker',
            },
            events: {
                click: (event: Event) => {
                    const target = event.target as HTMLElement;
                    const item = target.closest('.smiley-picker__item') as HTMLElement;
                    if (item) {
                        onPick(item.dataset.code!);
                        this._element.classList.remove(OPEN_CLASS);
                    } else if (target.closest('.smiley-picker__toggle')) {
                        this.loadImages();
                        this._element.classList.toggle(OPEN_CLASS);
                    }
                },
            },
        });

        document.addEventListener('click', (event) => {
            if (!this._element.contains(event.target as Node)) {
                this._element.classList.remove(OPEN_CLASS);
            }
        });
    }

    // The picker exists from the start on every page; its 25 pictures are
    // fetched only when somebody opens it for the first time.
    loadImages() {
        this._element.querySelectorAll('img[data-src]').forEach((image: HTMLImageElement) => {
            image.setAttribute('src', image.dataset.src!);
            image.removeAttribute('data-src');
        });
    }

    render() {
        return this.compile(template, this._props);
    }
}
