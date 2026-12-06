// Signing in, up and out, and a new password: the places where the password
// is at hand, so the keys of end-to-end encryption are made there (see e2e.ts).
import authApi from '../api/authApi.ts';
import usersApi from '../api/usersApi.ts';
import {
    createKeyPair, deriveSecrets, randomSalt, rewrapPrivateKey, unwrapPrivateKey,
} from './e2e.ts';
import { clearKeys, saveKeys } from './keyStore.ts';

// The server's answer to a sign-in of an account made before encryption.
const UPGRADE_REQUIRED = 'Password upgrade required';

const getMe = async () => ((await authApi.getUser()) as any).response;

// Opens the private key and keeps it in this browser. An account from before
// encryption gets its key pair now.
async function unlockKeys(wrapKey: CryptoKey) {
    let me = await getMe();
    if (!me.public_key) {
        const { publicKey, encryptedPrivateKey } = await createKeyPair(wrapKey);
        me = ((await usersApi.setKeys({
            public_key: publicKey,
            encrypted_private_key: encryptedPrivateKey,
        })) as any).response;
    }
    await saveKeys({
        userId: me.id,
        publicKey: me.public_key,
        privateKey: await unwrapPrivateKey(wrapKey, me.encrypted_private_key),
    });
}

export async function signIn(login: string, password: string) {
    const { salt } = ((await authApi.getSalt({ login })) as any).response;
    const { authKey, wrapKey } = await deriveSecrets(password, salt);
    try {
        await authApi.signIn({ login, auth_key: authKey });
    } catch (error: any) {
        if (error?.reason !== UPGRADE_REQUIRED) {
            throw error;
        }
        // The only time the password itself goes to the server: to prove it
        // once more before the account moves over to the auth key.
        await authApi.signIn({ login, auth_key: authKey, password });
    }
    await unlockKeys(wrapKey);
}

export async function signUp(login: string, password: string, profile: object = {}) {
    const salt = randomSalt();
    const { authKey, wrapKey } = await deriveSecrets(password, salt);
    const { publicKey, encryptedPrivateKey } = await createKeyPair(wrapKey);
    await authApi.signUp({
        ...profile,
        login,
        auth_key: authKey,
        kdf_salt: salt,
        public_key: publicKey,
        encrypted_private_key: encryptedPrivateKey,
    });
    await unlockKeys(wrapKey);
}

export async function changePassword(oldPassword: string, newPassword: string) {
    const me = await getMe();
    const old = await deriveSecrets(oldPassword, me.kdf_salt);
    const salt = randomSalt();
    const fresh = await deriveSecrets(newPassword, salt);
    let encryptedPrivateKey: string;
    try {
        encryptedPrivateKey = await rewrapPrivateKey(
            old.wrapKey,
            fresh.wrapKey,
            me.encrypted_private_key,
        );
    } catch {
        throw Object.assign(new Error('Password is incorrect'), { reason: 'Password is incorrect' });
    }
    await usersApi.changePassword({
        old_auth_key: old.authKey,
        new_auth_key: fresh.authKey,
        kdf_salt: salt,
        encrypted_private_key: encryptedPrivateKey,
    });
}

export async function signOut() {
    await clearKeys();
    await authApi.logout();
}
