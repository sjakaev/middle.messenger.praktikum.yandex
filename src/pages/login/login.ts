/* eslint-disable no-use-before-define */
import Block from '../../core/Block.ts';
import Router from '../../core/Router.ts';
import template from './template.ts';
import authApi from '../../api/authApi.ts';
import {
    Link,
    Button,
    Input,
    Form,
} from '../../components/index.ts';
import { loginValidation, passwordValidation } from '../../utils/validation.ts';
import { isCloseClick } from '../../components/window/titlebar.ts';

interface ILoginPageProps {
    // eslint-disable-next-line no-unused-vars
    events?: { [key: string]: (event: Event) => void };
    loginForm: Form;
    link: Link;
}

const validateLogin = () => {
    inputLogin.validateInput(loginValidation);
};

const validatePassword = () => {
    inputPassword.validateInput(passwordValidation);
};

const setAttributeValue = (event: Event) => {
    const target = event.target as HTMLInputElement;
    const newValue = target.value;
    const inputElement = event.target as HTMLInputElement;
    inputElement?.setAttribute('value', newValue);
};

const submitLoginForm = async (event: Event) => {
    event.preventDefault();
    event.stopPropagation();
    const form = document.querySelector('#login-form') as HTMLFormElement;
    const formData = new FormData(form);
    const login = formData.get('login') as string;
    const password = formData.get('password') as string;

    validateLogin();
    validatePassword();

    if (inputLogin._props.error || inputPassword._props.error) {
        return;
    }

    try {
        await authApi.signIn({ login, password });
        Router.go('/messenger');
    } catch (error: any) {
        if (error.reason === 'User already in system') {
            Router.go('/messenger');
            return;
        }
        // Wrong password, too many attempts: said under the password field.
        inputPassword.setProps({
            error: error?.reason || 'Could not sign in',
            value: password,
        });
    }
};

const handlerLinkClick = (event: Event) => {
    event.preventDefault();
    event.stopPropagation();

    Router.go('/sign-up');
};

const inputLogin: Input = new Input('div', {
    value: '',
    name: 'login',
    type: 'text',
    placeholder: 'Login',
    attr: {
        class: 'input login__input',
    },
    events: {
        focusout: validateLogin,
        input: setAttributeValue,
    },
});

const inputPassword: Input = new Input('div', {
    value: '',
    name: 'password',
    type: 'password',
    placeholder: 'Password',
    attr: {
        class: 'input login__input',
    },
    events: {
        focusout: validatePassword,
        input: setAttributeValue,
    },
});

const buttonSignIn: Button = new Button('button', {
    text: 'Sign in',
    attr: {
        class: 'btn login__button',
        type: 'submit',
    },
    events: {
        click: submitLoginForm,
    },
});

const link = new Link('div', {
    href: '#',
    text: 'Create a profile',
    class: 'login__footer-link',
    events: {
        click: handlerLinkClick,
    },
});

const loginForm = new Form('form', {
    inputLogin,
    inputPassword,
    buttonSignIn,
    events: {
        submit: submitLoginForm,
    },
    attr: {
        id: 'login-form',
        name: 'login',
    },
});

export default class LoginPage extends Block<ILoginPageProps> {
    constructor() {
        super('section', {
            loginForm,
            link,
            events: {
                // The cross of the window leads back to the landing page.
                click: (event: Event) => {
                    if (isCloseClick(event)) {
                        Router.go('/');
                    }
                },
            },
        });
    }

    render() {
        return this.compile(template, this._props);
    }
}
