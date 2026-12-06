// End-to-end encryption with what the browser has built in (Web Crypto).
//
// The password becomes two keys (PBKDF2, then HKDF): the auth key signs in
// instead of the password, the wrap key encrypts the user's private key. The
// server keeps the wrapped private key, so every device that knows the password
// can open it, and the server, which never sees the password, cannot.
//
// Every user has an ECDH key pair (P-256). Two people get the same chat key
// from their own private key and the other's public key; Saved Messages uses
// the owner's own public key. Messages and pictures are AES-GCM encrypted.

const PBKDF2_ITERATIONS = 600000;
const IV_BYTES = 12;
const CURVE = { name: 'ECDH', namedCurve: 'P-256' };
const AES = { name: 'AES-GCM', length: 256 };

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export const toBase64 = (data: ArrayBuffer | Uint8Array) => {
    const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
    let text = '';
    bytes.forEach((byte) => {
        text += String.fromCharCode(byte);
    });
    return btoa(text);
};

export const fromBase64 = (text: string) => Uint8Array.from(atob(text), (char) => char.charCodeAt(0));

const toHex = (data: ArrayBuffer) => [...new Uint8Array(data)]
    .map((byte) => byte.toString(16).padStart(2, '0')).join('');

const fromHex = (text: string) => Uint8Array.from(
    text.match(/../g) ?? [],
    (pair) => parseInt(pair, 16),
);

export const randomSalt = () => toHex(crypto.getRandomValues(new Uint8Array(16)).buffer);

const hkdf = (info: string) => ({
    name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: encoder.encode(info),
});

export async function deriveSecrets(password: string, salt: string) {
    const passwordKey = await crypto.subtle
        .importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
    const master = await crypto.subtle.deriveBits({
        name: 'PBKDF2', hash: 'SHA-256', salt: fromHex(salt), iterations: PBKDF2_ITERATIONS,
    }, passwordKey, 256);
    const masterKey = await crypto.subtle
        .importKey('raw', master, 'HKDF', false, ['deriveBits', 'deriveKey']);
    const authKey = toHex(await crypto.subtle.deriveBits(hkdf('kurlik auth'), masterKey, 256));
    const wrapKey = await crypto.subtle
        .deriveKey(hkdf('kurlik key wrap'), masterKey, AES, false, ['encrypt', 'decrypt']);
    return { authKey, wrapKey };
}

// IV and ciphertext together, the IV first.
export async function encryptBytes(key: CryptoKey, data: BufferSource) {
    const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
    const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, data);
    const result = new Uint8Array(IV_BYTES + ciphertext.byteLength);
    result.set(iv);
    result.set(new Uint8Array(ciphertext), IV_BYTES);
    return result;
}

export async function decryptBytes(key: CryptoKey, data: Uint8Array) {
    return crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: data.subarray(0, IV_BYTES) },
        key,
        data.subarray(IV_BYTES),
    );
}

export const encryptText = async (key: CryptoKey, text: string) => toBase64(
    await encryptBytes(key, encoder.encode(text)),
);

export const decryptText = async (key: CryptoKey, text: string) => decoder.decode(
    await decryptBytes(key, fromBase64(text)),
);

// A new pair: the public key as it is, the private one wrapped for the server.
export async function createKeyPair(wrapKey: CryptoKey) {
    const pair = await crypto.subtle.generateKey(CURVE, true, ['deriveBits']) as CryptoKeyPair;
    const privateKey = await crypto.subtle.exportKey('pkcs8', pair.privateKey);
    return {
        publicKey: toBase64(await crypto.subtle.exportKey('raw', pair.publicKey)),
        encryptedPrivateKey: toBase64(await encryptBytes(wrapKey, privateKey)),
    };
}

// The private key out of its wrapping. It cannot be exported again.
export async function unwrapPrivateKey(wrapKey: CryptoKey, encryptedPrivateKey: string) {
    const privateKey = await decryptBytes(wrapKey, fromBase64(encryptedPrivateKey));
    return crypto.subtle.importKey('pkcs8', privateKey, CURVE, false, ['deriveBits']);
}

// The same private key wrapped with another key: for a new password.
export async function rewrapPrivateKey(
    oldWrapKey: CryptoKey,
    newWrapKey: CryptoKey,
    encryptedPrivateKey: string,
) {
    const privateKey = await decryptBytes(oldWrapKey, fromBase64(encryptedPrivateKey));
    return toBase64(await encryptBytes(newWrapKey, privateKey));
}

export async function deriveChatKey(privateKey: CryptoKey, publicKey: string, chatId: number) {
    const otherKey = await crypto.subtle.importKey('raw', fromBase64(publicKey), CURVE, false, []);
    const shared = await crypto.subtle
        .deriveBits({ name: 'ECDH', public: otherKey }, privateKey, 256);
    const sharedKey = await crypto.subtle.importKey('raw', shared, 'HKDF', false, ['deriveKey']);
    return crypto.subtle
        .deriveKey(hkdf(`kurlik chat ${chatId}`), sharedKey, AES, false, ['encrypt', 'decrypt']);
}
