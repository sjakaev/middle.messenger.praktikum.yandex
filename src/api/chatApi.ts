import BaseAPI from './baseApi.ts';

class Api extends BaseAPI {
    constructor() {
        super('/chats');
    }

    getChats() {
        return this._http.get('');
    }

    getChatUsers(id: number) {
        return this._http.get(`/${id}/users`);
    }

    createChat(data: object) {
        return this._http.post('', data);
    }

    deleteChat(data: object) {
        return this._http.delete('', data);
    }

    addUsersToChat(data: object) {
        return this._http.put('/users', data);
    }

    deleteUsersFromChat(data: object) {
        return this._http.delete('/users', data);
    }

    uploadChatAvatar(data: object) {
        return this._http.put('/avatar', data);
    }

    // A connection that died quietly (a laptop after sleep) must not hang forever.
    sendMessage(chatId: number, data: object) {
        return this._http.post(`/${chatId}/messages`, data, 15000);
    }

    editMessage(chatId: number, id: number, data: object) {
        return this._http.put(`/${chatId}/messages/${id}`, data);
    }

    deleteMessage(chatId: number, id: number, forEveryone: boolean) {
        return this._http.delete(
            `/${chatId}/messages/${id}`,
            { for_everyone: forEveryone } as object,
        );
    }

    sendFile(chatId: number, data: object, encrypted = false) {
        return this._http.post(`/${chatId}/files${encrypted ? '?encrypted=1' : ''}`, data);
    }

    renameChat(chatId: number, data: object) {
        return this._http.put(`/${chatId}/title`, data);
    }

    getToken(chatId: number) {
        return this._http.post(`/token/${chatId}`, {}, 10000);
    }
}

const chatApi = new Api();
export default chatApi;

