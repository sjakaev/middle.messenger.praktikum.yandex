import Block from '../../../core/Block.ts';

// The paper clip next to the smileys: picks pictures to send to the open chat.
const template = `
    <label class="file-attach" title="Send a picture">
        <input class="file-attach__input" type="file"
            accept="image/png,image/jpeg,image/gif,image/webp" multiple />
        <svg class="file-attach__icon" viewBox="0 0 24 24" aria-label="Send a picture">
            <path d="M20 11.5L12.2 19.3C10 21.5 6.6 21.5 4.5 19.3C2.3 17.2 2.3 13.8 4.5 11.6L12.4 3.8
                C13.9 2.3 16.3 2.3 17.8 3.8C19.3 5.3 19.3 7.7 17.8 9.2L10.1 16.9C9.3 17.7 8 17.7 7.2 16.9
                C6.4 16.1 6.4 14.8 7.2 14L14.3 6.9" />
        </svg>
    </label>
`;

export default class FileAttach extends Block {
    // eslint-disable-next-line no-unused-vars
    constructor(onFiles: (files: File[]) => void) {
        super('div', {
            attr: {
                class: 'file-attach-wrapper',
            },
            events: {
                change: (event: Event) => {
                    const input = event.target as HTMLInputElement;
                    const files = [...(input.files ?? [])];
                    // The same picture can be chosen again right after.
                    input.value = '';
                    if (files.length) {
                        onFiles(files);
                    }
                },
            },
        });
    }

    render() {
        return this.compile(template, this._props);
    }
}
