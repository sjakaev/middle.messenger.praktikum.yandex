import BaseAPI from './baseApi.ts';

class Api extends BaseAPI {
    constructor() {
        super('/auth');
    }

    signUp(data: object) {
        return this._http.post('/signup', data);
    }

    // The salt the browser makes the keys with (see utils/e2e.ts).
    getSalt(data: object) {
        return this._http.post('/salt', data);
    }

    signIn(data: object) {
        return this._http.post('/signin', data);
    }

    getUser() {
        return this._http.get('/user');
    }

    logout() {
        return this._http.post('/logout');
    }
}

const authApi = new Api();
export default authApi;
