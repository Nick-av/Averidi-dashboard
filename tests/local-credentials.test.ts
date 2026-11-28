import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,scrypt as scryptCallback} from 'node:crypto';
import {promisify} from 'node:util';
import {hashPassword,verifyPassword,passwordHashNeedsUpgrade} from '../src/server/local-credentials';

const scrypt=promisify(scryptCallback);

test('new passwords use versioned, memory-hard scrypt parameters',async()=>{
 const password='A-strong-test-password-123';
 const stored=await hashPassword(password);
 assert.match(stored,/^scrypt\$65536\$8\$1\$/);
 assert.equal(passwordHashNeedsUpgrade(stored),false);
 assert.equal(await verifyPassword(password,stored),true);
 assert.equal(await verifyPassword('wrong-password',stored),false);
});

test('legacy scrypt credentials remain valid and are marked for upgrade',async()=>{
 const password='Existing-account-password-123',salt=randomBytes(16);
 const key=await scrypt(password,salt,64) as Buffer;
 const legacy='scrypt$'+salt.toString('hex')+'$'+key.toString('hex');
 assert.equal(await verifyPassword(password,legacy),true);
 assert.equal(await verifyPassword('incorrect',legacy),false);
 assert.equal(passwordHashNeedsUpgrade(legacy),true);
});
