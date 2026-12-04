import Handlebars from 'handlebars';

// A smiley travels as a plain text code like ":smile-7:" and is drawn on render.
export const SMILEYS_COUNT = 25;
const SMILEY_CODE = /:smile-(\d{1,2}):/g;

const isSmiley = (index: number) => index >= 1 && index <= SMILEYS_COUNT;

export const getSmileyCode = (index: number) => `:smile-${index}:`;
export const getSmileyUrl = (index: number) => `/smileys/smile-${index}.webp`;

// Safe HTML of a message: the text is escaped, known codes become images.
export const renderSmileys = (text: string) => Handlebars.escapeExpression(text)
    .replace(SMILEY_CODE, (code, index) => (isSmiley(Number(index))
        ? `<img class="smiley" src="${getSmileyUrl(Number(index))}" alt="smiley" />`
        : code));

// One-line previews cannot show images.
export const describeSmileys = (text?: string) => text
    ?.replace(SMILEY_CODE, (code, index) => (isSmiley(Number(index)) ? '[smiley]' : code));
