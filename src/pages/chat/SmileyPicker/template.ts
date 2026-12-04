const tmp = `
    <button class="smiley-picker__toggle" type="button" title="Smileys">
        <img src="{{toggleUrl}}" alt="Smileys" />
    </button>
    <div class="smiley-picker__panel">
        {{#each smileys}}
            <button class="smiley-picker__item" type="button" data-code="{{code}}">
                <img src="{{url}}" alt="smiley" />
            </button>
        {{/each}}
    </div>
`;

export default tmp;
