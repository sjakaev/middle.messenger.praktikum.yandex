import chai from 'chai';
import sinon from 'sinon';
import LiveSocket, {
    ANSWER_MS, CONNECT_MS, FIRST_RETRY_MS, PING_MS,
} from './LiveSocket.ts';

const { expect } = chai;

class FakeSocket extends EventTarget {
    static all: FakeSocket[] = [];
    readyState = 0;
    sent: any[] = [];

    constructor(public url: string) {
        super();
        FakeSocket.all.push(this);
    }

    send(text: string) {
        this.sent.push(JSON.parse(text));
    }

    // Like a dead network: closing is asked for, but no "close" event comes.
    close() {
        this.readyState = 2;
    }

    open() {
        this.readyState = 1;
        this.dispatchEvent(new Event('open'));
    }

    receive(data: object) {
        this.dispatchEvent(Object.assign(new Event('message'), { data: JSON.stringify(data) }));
    }

    drop(reason = '') {
        this.readyState = 3;
        this.dispatchEvent(Object.assign(new Event('close'), { reason }));
    }
}

describe('LiveSocket', () => {
    const realWebSocket = global.WebSocket;
    let clock: sinon.SinonFakeTimers;
    let live: LiveSocket;
    let options: any;

    const sockets = () => FakeSocket.all;
    const start = async (extra = {}) => {
        let token = 0;
        options = {
            getUrl: sinon.spy(async () => {
                token += 1;
                return `ws://test/${token}`;
            }),
            onOpen: sinon.spy(),
            onData: sinon.spy(),
            onStatus: sinon.spy(),
            onFinal: sinon.spy(),
            finalReasons: ['Chat deleted', 'No chat'],
            ...extra,
        };
        live = new LiveSocket(options);
        await clock.tickAsync(0);
    };

    beforeEach(() => {
        FakeSocket.all = [];
        global.WebSocket = FakeSocket as any;
        clock = sinon.useFakeTimers();
    });

    afterEach(() => {
        live.close();
        clock.restore();
        global.WebSocket = realWebSocket;
    });

    it('comes back after a lost connection, with a new token', async () => {
        await start();
        sockets()[0].open();
        sockets()[0].drop();
        expect(options.onStatus.lastCall.args[0]).to.equal(false);

        await clock.tickAsync(FIRST_RETRY_MS);
        expect(sockets().map(({ url }) => url)).to.deep.equal(['ws://test/1', 'ws://test/2']);
        sockets()[1].open();
        expect(options.onStatus.lastCall.args[0]).to.equal(true);
        expect(options.onOpen.callCount).to.equal(2);
    });

    it('notices a connection that died without a word', async () => {
        await start();
        sockets()[0].open();
        sockets()[0].receive({ type: 'read' });
        await clock.tickAsync(PING_MS);
        expect(sockets()[0].sent).to.deep.equal([{ type: 'ping' }]);

        await clock.tickAsync(ANSWER_MS + FIRST_RETRY_MS);
        expect(sockets()).to.have.length(2);
        // What the dead one says later is not listened to.
        sockets()[0].receive({ type: 'message' });
        expect(options.onData.callCount).to.equal(1);
    });

    it('stays while the server answers', async () => {
        await start();
        sockets()[0].open();
        sockets()[0].receive({ type: 'read' });
        for (let turn = 0; turn < 5; turn += 1) {
            // eslint-disable-next-line no-await-in-loop
            await clock.tickAsync(PING_MS);
            sockets()[0].receive({ type: 'pong' });
        }
        expect(sockets()).to.have.length(1);
    });

    it('waits longer after every failure and starts at once when the network is back', async () => {
        await start({ getUrl: sinon.stub().rejects(null) });
        await clock.tickAsync(FIRST_RETRY_MS);
        expect(options.getUrl.callCount).to.equal(2);
        await clock.tickAsync(FIRST_RETRY_MS);
        expect(options.getUrl.callCount).to.equal(2);
        await clock.tickAsync(FIRST_RETRY_MS);
        expect(options.getUrl.callCount).to.equal(3);

        window.dispatchEvent(new window.Event('online'));
        expect(options.getUrl.callCount).to.equal(4);
    });

    it('gives up an attempt that hangs', async () => {
        await start({ getUrl: sinon.spy(() => new Promise(() => {})) });
        await clock.tickAsync(CONNECT_MS + FIRST_RETRY_MS);
        expect(options.getUrl.callCount).to.equal(2);
    });

    it('does not come back to a chat that is gone', async () => {
        await start();
        sockets()[0].open();
        sockets()[0].drop('Chat deleted');
        await clock.tickAsync(120000);
        expect(options.onFinal.callCount).to.equal(1);
        expect(sockets()).to.have.length(1);

        FakeSocket.all = [];
        await start({ getUrl: sinon.stub().rejects({ reason: 'No chat' }) });
        await clock.tickAsync(120000);
        expect(options.onFinal.callCount).to.equal(1);
        expect(options.getUrl.callCount).to.equal(1);
    });

    it('stays closed once closed, also in the middle of connecting', async () => {
        await start();
        live.close();
        sockets()[0].open();
        await clock.tickAsync(120000);
        window.dispatchEvent(new window.Event('online'));
        expect(options.onOpen.callCount).to.equal(0);
        expect(sockets()).to.have.length(1);
        expect(live.send({ type: 'ping' })).to.equal(false);
    });
});
