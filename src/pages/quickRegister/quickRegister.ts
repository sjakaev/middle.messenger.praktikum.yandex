/* eslint-disable no-use-before-define */
import Block from '../../core/Block.ts';
import Router from '../../core/Router.ts';
import registerTemplate from '../register/template.ts';
import authApi from '../../api/authApi.ts';
import {
    Button,
    Input,
    Link,
    Form,
    Select,
} from '../../components/index.ts';
import { loginValidation, passwordValidation } from '../../utils/validation.ts';
import { isCloseClick } from '../../components/window/titlebar.ts';

interface IQuickRegisterPageProps {
    // eslint-disable-next-line no-unused-vars
    events?: { [key: string]: (event: Event) => void };
    registerForm: Form;
    authLink: Link;
}

const getInputValue = (input: Input) => input.getValue() || '';

const validateLogin = () => {
    inputLogin.validateInput(loginValidation);
};

const validatePassword = () => {
    inputPassword.validateInput(passwordValidation);
};

const validateRepeatPassword = () => {
    inputRepeatPassword.validateConfirmPassword(
        getInputValue(inputPassword),
        getInputValue(inputRepeatPassword),
    );
};

const setAttributeValue = (event: Event) => {
    const target = event.target as HTMLInputElement;
    target.setAttribute('value', target.value);
};

const submitRegisterForm = async (event: Event) => {
    event.preventDefault();
    event.stopPropagation();

    validateLogin();
    validatePassword();
    validateRepeatPassword();

    if (inputLogin._props.error
        || inputPassword._props.error
        || inputRepeatPassword._props.error
    ) {
        return;
    }

    const login = getInputValue(inputLogin);
    try {
        await authApi.signUp({
            login,
            password: getInputValue(inputPassword),
            gender: selectGender.getValue(),
        });
        Router.go('/messenger');
    } catch (error: any) {
        inputLogin.setProps({
            error: error?.reason || 'Registration error',
            value: login,
        });
    }
};

const inputLogin: Input = new Input('div', {
    value: '',
    label: 'Login',
    name: 'login',
    placeholder: 'Login',
    type: 'text',
    attr: {
        class: 'input register__input',
    },
    events: {
        focusout: validateLogin,
        input: setAttributeValue,
    },
});

const inputPassword: Input = new Input('div', {
    value: '',
    label: 'Password',
    name: 'password',
    type: 'password',
    placeholder: 'Password',
    attr: {
        class: 'input register__input',
    },
    events: {
        focusout: validatePassword,
        input: setAttributeValue,
    },
});

const inputRepeatPassword: Input = new Input('div', {
    value: '',
    label: 'Repeat password',
    name: 'second_password',
    type: 'password',
    placeholder: 'Repeat password',
    attr: {
        class: 'input register__input',
    },
    events: {
        focusout: validateRepeatPassword,
        input: setAttributeValue,
    },
});

const selectGender = new Select('div', {
    name: 'gender',
    label: 'Gender',
    options: [
        { value: '', text: 'Not specified' },
        { value: 'male', text: 'Male' },
        { value: 'female', text: 'Female' },
    ],
    attr: {
        class: 'input register__input',
    },
});

const buttonRegister: Button = new Button('button', {
    text: 'Sign up',
    attr: {
        type: 'submit',
        class: 'btn register__button',
    },
});

const authLink = new Link('div', {
    href: '#',
    text: 'Sign in',
    events: {
        click: (event: Event) => {
            event.preventDefault();
            event.stopPropagation();
            Router.go('/sign-in');
        },
    },
});

const registerForm = new Form('form', {
    inputLogin,
    inputPassword,
    inputRepeatPassword,
    selectGender,
    buttonRegister,
    events: {
        submit: submitRegisterForm,
    },
    attr: {
        name: 'register',
        id: 'register-form',
    },
});

export default class QuickRegisterPage extends Block<IQuickRegisterPageProps> {
    constructor() {
        super('section', {
            registerForm,
            authLink,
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
        return this.compile(registerTemplate, this._props);
    }
}
