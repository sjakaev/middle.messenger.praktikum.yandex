const tpl = `
    <label class="input__label" for="{{name}}">{{label}}</label>
    <div class="input__item-wrapper">
        <select class="input__item" id="{{name}}" name="{{name}}">
            {{#each options}}
                <option value="{{value}}">{{text}}</option>
            {{/each}}
        </select>
    </div>
`;

export default tpl;
