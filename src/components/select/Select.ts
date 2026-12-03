import tpl from './template.ts';
import Block from '../../core/Block.ts';

export interface ISelectProps {
    name: string;
    label?: string;
    options: { value: string; text: string }[];
    attr?: { [key: string]: string };
}

export default class Select extends Block<ISelectProps> {
    render() {
        return this.compile(tpl, this._props);
    }

    getValue(): string {
        return this._element.querySelector('select').value;
    }
}
