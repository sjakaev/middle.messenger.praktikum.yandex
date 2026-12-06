import chai from 'chai';
import sinon from 'sinon';
import router from './Router.ts';
import Block from './Block.ts';

const { expect } = chai;

describe('Router', () => {
    let historyBackStub: any;
    let historyForwardStub: any;

    beforeEach(() => {
        historyBackStub = sinon.stub(window.history, 'back');
        historyForwardStub = sinon.stub(window.history, 'forward');
    });

    afterEach(() => {
        sinon.restore();
        historyBackStub.restore();
    });

    it('method "use" should add a new route', () => {
        class TestPage extends Block<any> {
            constructor() {
                const props = {};
                super('div', props);
            }
            render() {
                return this.compile('', this._props);
            }
        }
        const testPage = new TestPage();
        router.use('/test', testPage);
        const hasRoute = router.routes?.some((route: any) => route._pathname === '/test');
        expect(hasRoute).to.be.true;
    });

    it('method "go" should provide transition to the route', () => {
        router.go('/messenger');
        expect(window.location.pathname).to.equal('/messenger');
    });

    it('an unknown address should show the "not found" page', () => {
        class NotFoundPage extends Block<any> {
            constructor() {
                super('div', { attr: { class: 'not-found' } });
            }
            render() {
                return this.compile('<p>404</p>', this._props);
            }
        }
        const app = document.createElement('div');
        app.id = 'app';
        document.body.append(app);
        router.use('/error404', NotFoundPage);

        router.go('/no-such-page');

        expect(window.location.pathname).to.equal('/no-such-page');
        expect(app.querySelector('.not-found')).to.not.equal(null);
        app.remove();
    });

    it('method "back" should call window.history.back', () => {
        router.back();
        expect(historyBackStub.calledOnce).to.be.true;
    });

    it('method "forward" should call window.history.forward', () => {
        router.forward();
        expect(historyForwardStub.calledOnce).to.be.true;
    });
});
