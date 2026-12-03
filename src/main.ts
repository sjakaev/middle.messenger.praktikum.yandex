import Router from './core/Router.ts';

import {
    LoginPage,
    RegisterPage,
    QuickRegisterPage,
    ChatPage,
    Error404Page,
    Error500Page,
    UserSettingsPage,
} from './pages/index.ts';

Router
    .use('/', LoginPage)
    .use('/error404', Error404Page)
    .use('/messenger', ChatPage)
    .use('/sign-up', QuickRegisterPage)
    // Full registration form, kept for a possible return to it.
    .use('/sign-up-full', RegisterPage)
    .use('/error500', Error500Page)
    .use('/settings', UserSettingsPage)
    .start();
