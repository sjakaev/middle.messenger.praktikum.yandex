const tmp = `
    <button class="smiley-picker__toggle" type="button" title="Smileys">
        <img src="{{toggleUrl}}" alt="Smileys" />
    </button>
    <div class="smiley-picker__panel">
        {{#each smileys}}
            <button class="smiley-picker__item" type="button" data-code="{{code}}">
                <img data-src="{{url}}" alt="smiley" width="36" height="36" />
            </button>
        {{/each}}
    </div>
`;

export default tmp;
