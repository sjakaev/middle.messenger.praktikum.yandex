import chai from 'chai';
import {
    createKeyPair, decryptText, deriveChatKey, deriveSecrets, encryptText, fromBase64,
    randomSalt, rewrapPrivateKey, toBase64, unwrapPrivateKey,
} from './e2e.ts';

const { expect } = chai;

// A user as the browser has them after signing in.
async function makeUser(password: string) {
    const salt = randomSalt();
    const { wrapKey } = await deriveSecrets(password, salt);
    const { publicKey, encryptedPrivateKey } = await createKeyPair(wrapKey);
    const privateKey = await unwrapPrivateKey(wrapKey, encryptedPrivateKey);
    return {
        salt, wrapKey, publicKey, encryptedPrivateKey, privateKey,
    };
}

describe('End-to-end encryption', function e2e() {
    // PBKDF2 is slow on purpose.
    this.timeout(20000);

    it('the same password and salt give the same auth key, another password another one', async () => {
        const salt = randomSalt();
        const first = await deriveSecrets('pigeon', salt);
        const again = await deriveSecrets('pigeon', salt);
        const other = await deriveSecrets('pigeon2', salt);
        expect(first.authKey).to.match(/^[a-f0-9]{64}$/);
        expect(again.authKey).to.equal(first.authKey);
        expect(other.authKey).to.not.equal(first.authKey);
    });

    it('two users get the same chat key: one encrypts, the other reads', async () => {
        const alice = await makeUser('alice');
        const bob = await makeUser('bob');
        const aliceKey = await deriveChatKey(alice.privateKey, bob.publicKey, 7);
        const bobKey = await deriveChatKey(bob.privateKey, alice.publicKey, 7);

        const encrypted = await encryptText(aliceKey, 'Coo! 🐦 привет');
        expect(encrypted).to.not.include('Coo');
        expect(await decryptText(bobKey, encrypted)).to.equal('Coo! 🐦 привет');
    });

    it('a key of another chat, a stranger or a changed message do not open it', async () => {
        const alice = await makeUser('alice');
        const bob = await makeUser('bob');
        const eve = await makeUser('eve');
        const key = await deriveChatKey(alice.privateKey, bob.publicKey, 7);
        const encrypted = await encryptText(key, 'secret');

        const otherChat = await deriveChatKey(bob.privateKey, alice.publicKey, 8);
        const stranger = await deriveChatKey(eve.privateKey, alice.publicKey, 7);
        const bytes = fromBase64(encrypted);
        bytes[bytes.length - 1] ^= 1;

        const failures = await Promise.all([
            decryptText(otherChat, encrypted),
            decryptText(stranger, encrypted),
            decryptText(key, toBase64(bytes)),
        ].map((attempt) => attempt.then(() => false, () => true)));
        expect(failures).to.deep.equal([true, true, true]);
    });

    it('Saved Messages: the own public key gives a working key', async () => {
        const alice = await makeUser('alice');
        const key = await deriveChatKey(alice.privateKey, alice.publicKey, 3);
        expect(await decryptText(key, await encryptText(key, 'note'))).to.equal('note');
    });

    it('a new password wraps the same private key, the old one no longer opens it', async () => {
        const alice = await makeUser('old password');
        const bob = await makeUser('bob');
        const newSalt = randomSalt();
        const { wrapKey: newWrapKey } = await deriveSecrets('new password', newSalt);
        const rewrapped = await rewrapPrivateKey(
            alice.wrapKey,
            newWrapKey,
            alice.encryptedPrivateKey,
        );

        const privateKey = await unwrapPrivateKey(newWrapKey, rewrapped);
        const before = await deriveChatKey(alice.privateKey, bob.publicKey, 1);
        const after = await deriveChatKey(privateKey, bob.publicKey, 1);
        expect(await decryptText(after, await encryptText(before, 'hi'))).to.equal('hi');

        const opened = await unwrapPrivateKey(alice.wrapKey, rewrapped).then(() => true, () => false);
        expect(opened).to.equal(false);
    });
});
