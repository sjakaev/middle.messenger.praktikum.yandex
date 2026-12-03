import BaseAPI from './baseApi.ts';

class Api extends BaseAPI {
    constructor() {
        super('/friends');
    }

    getFriends() {
        return this._http.get('');
    }

    addFriend(data: object) {
        return this._http.post('', data);
    }
}

const friendsApi = new Api();
export default friendsApi;
