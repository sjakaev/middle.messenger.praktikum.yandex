import BaseAPI from './baseApi.ts';

class Api extends BaseAPI {
    constructor() {
        super('/push');
    }

    getKey() {
        return this._http.get('/key');
    }

    subscribe(data: object) {
        return this._http.post('/subscribe', data);
    }

    unsubscribe(data: object) {
        return this._http.post('/unsubscribe', data);
    }
}

const pushApi = new Api();
export default pushApi;
