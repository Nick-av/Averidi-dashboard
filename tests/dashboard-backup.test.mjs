import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,rm,chmod,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {databaseEnvironment,backupRetentionCandidates,encryptFile,decryptFile} from '../scripts/dashboard-backup.mjs';

test('backup database URL maps credentials into libpq environment without putting them in arguments',()=>{
 const result=databaseEnvironment('postgresql://backup_user:secret%3Avalue@127.0.0.1:5432/dashboard?schema=public&sslmode=verify-full');
 assert.deepEqual(result.identity,{host:'127.0.0.1',port:'5432',database:'dashboard',user:'backup_user'});
 assert.equal(result.env.PGPASSWORD,'secret:value');
 assert.equal(result.env.PGSSLMODE,'verify-full');
 assert.throws(()=>databaseEnvironment('https://example.test/database'),/DATABASE_BACKUP_URL_INVALID/);
 assert.throws(()=>databaseEnvironment('postgresql://user:pass@db.test/dashboard?schema=other'),/DATABASE_BACKUP_URL_INVALID/);
});

test('backup retention only selects completed backups older than the configured window',()=>{
 const now=Date.parse('2026-11-30T00:00:00.000Z');
 const entries=[
  {name:'old-complete',complete:true,createdAt:'2026-10-01T00:00:00.000Z'},
  {name:'recent-complete',complete:true,createdAt:'2026-11-29T00:00:00.000Z'},
  {name:'old-incomplete',complete:false,createdAt:'2026-10-01T00:00:00.000Z'},
  {name:'invalid-date',complete:true,createdAt:'invalid'},
 ];
 assert.deepEqual(backupRetentionCandidates(entries,now,30),['old-complete']);
 assert.throws(()=>backupRetentionCandidates(entries,now,2),/BACKUP_RETENTION_INVALID/);
});

test('database backups encrypt, authenticate and restore large-stream content without exposing plaintext',async()=>{
 const folder=await mkdtemp(path.join(tmpdir(),'averidi-dashboard-backup-'));
 await chmod(folder,0o700);
 const source=path.join(folder,'source.dump'),encrypted=path.join(folder,'database.dump.enc'),restored=path.join(folder,'restored.dump');
 const original=Buffer.concat([Buffer.from('dashboard database recovery fixture:'),Buffer.alloc(1024*1024,37)]);
 const key=Buffer.alloc(32,19);
 try{
  await writeFile(source,original,{mode:0o600});
  const details=await encryptFile(source,encrypted,key);
  assert.equal(details.size,String(original.length));
  assert.equal((await readFile(encrypted)).includes(Buffer.from('dashboard database recovery fixture:')),false);
  assert.equal((await stat(encrypted)).mode&0o077,0);
  assert.equal((await stat(encrypted+'.meta')).mode&0o077,0);
  await decryptFile(encrypted,restored,key);
  assert.deepEqual(await readFile(restored),original);
  await assert.rejects(()=>decryptFile(encrypted,path.join(folder,'wrong-key.dump'),Buffer.alloc(32,20)),/DATABASE_BACKUP_CORRUPT/);
  const damaged=await readFile(encrypted);damaged[damaged.length-1]^=1;await writeFile(encrypted,damaged);
  await assert.rejects(()=>decryptFile(encrypted,path.join(folder,'damaged.dump'),key),/DATABASE_BACKUP_CORRUPT/);
 }finally{await rm(folder,{recursive:true,force:true});}
});
