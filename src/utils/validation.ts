// eslint-disable-next-line no-unused-vars
type Validator = (value: string) => string | false;

export const optional = (validator: Validator): Validator => (value) => (
    value ? validator(value) : false
);

export const emailValidation = (value: string) => {
    const emailPattern = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]+$/;
    if (!emailPattern.test(value)) {
        return 'Invalid mail format';
    }
    return false;
};

export const loginValidation = (value: string) => {
    const loginPattern = /^(?=.*[A-Za-z])[A-Za-z0-9_-]{3,20}$/;
    if (!loginPattern.test(value)) {
        return 'Invalid login format';
    }
    return false;
};

export const displayNameValidation = (value: string) => {
    const loginPattern = /^(?=.*[A-Za-z])[A-Za-z0-9_-]{3,20}$/;
    if (!loginPattern.test(value)) {
        return 'Invalid display name';
    }
    return false;
};

export const passwordValidation = (value: string) => {
    if (!value) {
        return 'Password cannot be empty';
    }
    if (value.length > 100) {
        return 'Password is too long';
    }
    return false;
};

export const nameValidation = (value: string) => {
    const namePattern = /^[A-ZА-Я][a-zа-яA-ZА-Я-]*$/;
    if (!namePattern.test(value)) {
        return 'Invalid name format';
    }
    return false;
};

export const phoneValidation = (value: string) => {
    const phonePattern = /^\+?\d{10,15}$/;
    if (!phonePattern.test(value)) {
        return 'Invalid phone format';
    }
    return false;
};

export const messageValidation = (value: string) => {
    if (!value.trim()) {
        return 'Field cannot be empty';
    }
    return false;
};
