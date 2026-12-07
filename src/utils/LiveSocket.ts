// A WebSocket that comes back by itself: after a lost network, a sleeping
// laptop or a restarted server. A connection can also die without a word, so
// silence is checked with a ping.

interface LiveSocketOptions {
    // Asked before every attempt: the token in the address works once.
    getUrl: () => Promise<string>;
    onOpen: () => void;
    // eslint-disable-next-line no-unused-vars
    onData: (data: any) => void;
    // eslint-disable-next-line no-unused-vars
    onStatus: (isOnline: boolean) => void;
    // Reasons of the server after which there is nothing to come back to.
    finalReasons: string[];
    onFinal: () => void;
}

export const PING_MS = 25000;
export const ANSWER_MS = 8000;
export const CONNECT_MS = 12000;
export const FIRST_RETRY_MS = 1000;
export const MAX_RETRY_MS = 30000;

export default class LiveSocket {
    _options: LiveSocketOptions;
    _socket: WebSocket | null = null;
    _isClosed = false;
    _isWaitingToRetry = false;
    _failures = 0;
    // Tells the answers of the current attempt from those of abandoned ones.
    _attempt = 0;
    // One thing at a time is waited for: a connection, an answer, the next ping or retry.
    _timer: ReturnType<typeof setTimeout> | undefined;

    constructor(options: LiveSocketOptions) {
        this._options = options;
        window.addEventListener('online', this._check);
        window.addEventListener('focus', this._check);
        document.addEventListener('visibilitychange', this._check);
        this._connect();
    }

    get isOpen() {
        return this._socket?.readyState === 1;
    }

    send(data: object) {
        if (!this.isOpen) {
            return false;
        }
        this._socket!.send(JSON.stringify(data));
        return true;
    }

    close() {
        this._isClosed = true;
        window.removeEventListener('online', this._check);
        window.removeEventListener('focus', this._check);
        document.removeEventListener('visibilitychange', this._check);
        clearTimeout(this._timer);
        this._abandon();
    }

    _wait(ms: number, action: () => void) {
        clearTimeout(this._timer);
        this._timer = setTimeout(action, ms);
    }

    _abandon() {
        const socket = this._socket;
        this._socket = null;
        this._attempt += 1;
        socket?.close();
    }

    async _connect() {
        this._isWaitingToRetry = false;
        this._abandon();
        const attempt = this._attempt;
        this._wait(CONNECT_MS, () => this._lose());

        let url: string;
        try {
            url = await this._options.getUrl();
        } catch (error: any) {
            if (attempt === this._attempt) {
                this._lose(error?.reason);
            }
            return;
        }
        if (attempt !== this._attempt) {
            return;
        }

        const socket = new WebSocket(url);
        this._socket = socket;
        const whenCurrent = (action: (event: any) => void) => (event: any) => {
            if (socket === this._socket) {
                action(event);
            }
        };
        socket.addEventListener('open', whenCurrent(() => {
            this._options.onStatus(true);
            this._options.onOpen();
            this._wait(ANSWER_MS, () => this._lose());
        }));
        socket.addEventListener('message', whenCurrent((event) => {
            // Any word from the server means the connection is alive.
            this._failures = 0;
            this._wait(PING_MS, () => this._ping());
            try {
                this._options.onData(JSON.parse(event.data));
            } catch (error) {
                console.error('Socket message error:', error);
            }
        }));
        socket.addEventListener('close', whenCurrent((event) => this._lose(event.reason)));
    }

    _lose(reason = '') {
        if (this._isClosed) {
            return;
        }
        if (this._options.finalReasons.includes(reason)) {
            this.close();
            this._options.onFinal();
            return;
        }
        this._abandon();
        this._options.onStatus(false);
        this._isWaitingToRetry = true;
        this._wait(
            Math.min(FIRST_RETRY_MS * 2 ** this._failures, MAX_RETRY_MS),
            () => this._connect(),
        );
        this._failures += 1;
    }

    _ping() {
        this.send({ type: 'ping' });
        this._wait(ANSWER_MS, () => this._lose());
    }

    // The network or the user is back: find out now rather than at the next turn.
    _check = () => {
        if (document.visibilityState === 'hidden') {
            return;
        }
        if (this.isOpen) {
            this._ping();
        } else if (this._isWaitingToRetry) {
            this._failures = 0;
            this._connect();
        }
    };
}
