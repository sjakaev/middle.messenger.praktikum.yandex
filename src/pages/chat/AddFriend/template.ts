const tmp = `
    <div class="add-friend__row">
        <input
            class="add-friend__input"
            name="friend_login"
            type="text"
            placeholder="Friend's login"
            value="{{value}}"
            autocomplete="off"
        />
        <button class="btn add-friend__button" type="submit">Add</button>
    </div>
    {{#if error}}
        <p class="add-friend__error">{{ error }}</p>
    {{/if}}
`;

export default tmp;
