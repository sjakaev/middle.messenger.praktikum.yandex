import HTTPTransport from '../core/HTTPTransport.ts';

export const RESOURCES_URL = `${HTTPTransport.API_URL}/resources`;

export const getResourceUrl = (resourcePath?: string | null) => (
    resourcePath ? `${RESOURCES_URL}${resourcePath}` : ''
);

export const getChatSocketUrl = (userId: number, chatId: number, token: string) => {
    const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
    return `${protocol}://${window.location.host}/ws/chats/${userId}/${chatId}/${token}`;
};
