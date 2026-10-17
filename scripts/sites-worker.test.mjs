/* global Request */
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,readFile,writeFile,readdir,rm} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {pathToFileURL} from 'node:url';
import {Buffer} from 'node:buffer';
import {buildSitesWorker,DELIVERY_POLICY} from './build-sites-worker.mjs';

const version='0123456789abcdef';
const canonicalPolicy="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'";
const headers="/*\n  X-Content-Type-Options: nosniff\n  Content-Security-Policy: "+canonicalPolicy+"\n  Cache-Control: no-cache\n\n/assets/*\n  Cache-Control: public, max-age=31536000, immutable\n";
function htmlNonce(response){
  const policy=response.headers.get('content-security-policy');
  const matches=[...policy.matchAll(/ 'nonce-([A-Za-z0-9+/]{22}==)'/g)];
  assert.equal(matches.length,1);const nonce=matches[0][1];
  assert.equal(Buffer.from(nonce,'base64').length,16);assert.equal(Buffer.from(nonce,'base64').toString('base64'),nonce);
  assert.equal(policy.replace(matches[0][0],''),canonicalPolicy);
  assert.match(policy,/; script-src 'nonce-[A-Za-z0-9+/]{22}==' 'self';/);
  assert.doesNotMatch(policy.split(';').find(directive=>directive.trim().startsWith('script-src ')),/unsafe-inline|unsafe-eval/);
  return nonce;
}
async function fixture(t,{staticSite=false,large=false}={}){
  const directory=await mkdtemp(path.join(os.tmpdir(),'company-idle-worker-tests-'));
  t.after(async()=>{assert.ok(path.resolve(directory).startsWith(path.join(os.tmpdir(),'company-idle-worker-tests-')));await rm(directory,{recursive:true,force:true});});
  await mkdir(path.join(directory,'.openai'));await mkdir(path.join(directory,'public'));await mkdir(path.join(directory,'dist/assets'),{recursive:true});
  await writeFile(path.join(directory,'package.json'),JSON.stringify({type:'module'}));
  await writeFile(path.join(directory,'.openai/hosting.json'),JSON.stringify({project_id:'appgprj_worker_fixture',...(staticSite?{static:{directory:'dist'}}:{})}));
  await writeFile(path.join(directory,'public/_headers'),headers);await writeFile(path.join(directory,'dist/_headers'),headers);
  const files={'index.html':Buffer.from('<title>Exact unchanged game</title>'),'assets/game.js':Buffer.from('export const value=1;'),'assets/game.css':Buffer.from('body{color:#123}'),'assets/image.webp':Buffer.from([0,1,255,128,20,0])};
  if(large)for(let index=0;index<3;index++)files[`assets/large${index}.webp`]=Buffer.alloc(2_200_000,index+1);
  for(const [name,bytes] of Object.entries(files))await writeFile(path.join(directory,'dist',name),bytes);
  await writeFile(path.join(directory,'dist/offline-manifest.json'),JSON.stringify({version,files:Object.keys(files)}));await writeFile(path.join(directory,'dist/sw.js'),`const versionCache='company-idle-runtime-${version}';`);
  return {directory,files};
}
async function artifact(directory){return import(pathToFileURL(path.join(directory,'dist/server/index.js')).href);}

test('static hosting skips without changing its existing dist or manifest',async t=>{
  const {directory}=await fixture(t,{staticSite:true});const before=await readFile(path.join(directory,'dist/offline-manifest.json'));
  assert.equal((await buildSitesWorker({projectDirectory:directory})).status,'SKIPPED_STATIC_PROJECT');assert.deepEqual(await readFile(path.join(directory,'dist/offline-manifest.json')),before);assert.deepEqual((await readdir(path.join(directory,'.openai'))).sort(),['hosting.json']);
});
test('worker build preserves original bytes, emits only the supported two-file artifact, and serves all MIME and header rules',async t=>{
  const {directory,files}=await fixture(t);const config=await readFile(path.join(directory,'.openai/hosting.json'));
  const built=await buildSitesWorker({projectDirectory:directory});assert.equal(built.status,'BUILT_WORKER');assert.notEqual(built.deliveryBuild,version);assert.equal(built.policyVersion,DELIVERY_POLICY);assert.equal(DELIVERY_POLICY,'company-idle-worker-headers-v2-nonce');
  const report=JSON.parse(await readFile(built.reportPath,'utf8'));assert.deepEqual(report.headerRules,[['/*',{'X-Content-Type-Options':'nosniff','Content-Security-Policy':canonicalPolicy,'Cache-Control':'no-cache'}],['/assets/*',{'Cache-Control':'public, max-age=31536000, immutable'}]]);
  assert.deepEqual((await readdir(path.join(directory,'dist'))).sort(),['.openai','server']);assert.deepEqual(await readFile(path.join(directory,'dist/.openai/hosting.json')),Buffer.concat([config,Buffer.from('\n')]));
  const worker=await artifact(directory);assert.equal(worker.assetCacheState().decodeCount,0);
  const expectedTypes={'index.html':'text/html; charset=utf-8','assets/game.js':'text/javascript; charset=utf-8','assets/game.css':'text/css; charset=utf-8','assets/image.webp':'image/webp'};
  for(const [name,bytes] of Object.entries(files)){
    assert.deepEqual(await readFile(path.join(built.sourceArchive,name)),bytes);
    const head=worker.default.fetch(new Request('https://fixture.example/'+name,{method:'HEAD'}));assert.equal(head.status,200);assert.equal((await head.arrayBuffer()).byteLength,0);assert.equal(head.headers.get('content-length'),String(bytes.length));assert.equal(worker.assetCacheState().decodeCount,0);
  }
  for(const [name,bytes] of Object.entries(files)){
    const response=worker.default.fetch(new Request('https://fixture.example/'+name));assert.deepEqual(Buffer.from(await response.arrayBuffer()),bytes);assert.equal(response.headers.get('content-type'),expectedTypes[name]);assert.equal(response.headers.get('x-content-type-options'),'nosniff');if(name==='index.html')htmlNonce(response);else assert.equal(response.headers.get('content-security-policy'),canonicalPolicy);assert.equal(response.headers.get('cache-control'),name.startsWith('assets/')?'public, max-age=31536000, immutable':'no-cache');
  }
  const manifest=await worker.default.fetch(new Request('https://fixture.example/offline-manifest.json')).json();assert.deepEqual(manifest,{version:built.deliveryBuild,files:Object.keys(files)});assert.equal(await worker.default.fetch(new Request('https://fixture.example/sw.js')).text(),`const versionCache='company-idle-runtime-${built.deliveryBuild}';`);
});

test('HTML GET and HEAD use fresh independent 128-bit nonces without modifying bytes or decoding HEAD',async t=>{
  const {directory,files}=await fixture(t);await buildSitesWorker({projectDirectory:directory});const worker=await artifact(directory);const nonces=new Set();
  for(let index=0;index<12;index++){
    const response=worker.default.fetch(new Request('https://fixture.example/'+(index%2?'index.html':''),{method:'HEAD'}));assert.equal(response.status,200);assert.equal((await response.arrayBuffer()).byteLength,0);nonces.add(htmlNonce(response));assert.equal(worker.assetCacheState().decodeCount,0);
  }
  for(let index=0;index<12;index++){
    const response=worker.default.fetch(new Request('https://fixture.example/'+(index%2?'index.html':'')));assert.equal(response.status,200);nonces.add(htmlNonce(response));assert.deepEqual(Buffer.from(await response.arrayBuffer()),files['index.html']);
  }
  assert.equal(nonces.size,24);assert.equal(worker.assetCacheState().decodeCount,1);
  for(const name of ['assets/game.js','assets/game.css','offline-manifest.json','sw.js'])for(const method of ['GET','HEAD']){const response=worker.default.fetch(new Request('https://fixture.example/'+name,{method}));assert.equal(response.headers.get('content-security-policy'),canonicalPolicy);}
});

test('nonce generation failures fail closed for HTML while errors and other assets preserve canonical policy',async t=>{
  const {directory}=await fixture(t);await buildSitesWorker({projectDirectory:directory});const worker=await artifact(directory);const descriptor=Object.getOwnPropertyDescriptor(globalThis,'crypto');let entropyCalls=0;
  Object.defineProperty(globalThis,'crypto',{configurable:true,value:{getRandomValues(bytes){entropyCalls++;assert.ok(bytes instanceof Uint8Array);assert.equal(bytes.byteLength,16);throw new Error('Entropy unavailable');}}});
  try{
    for(const method of ['GET','HEAD']){const response=worker.default.fetch(new Request('https://fixture.example/',{method}));assert.equal(response.status,500);assert.equal(response.headers.get('cache-control'),'no-store');assert.equal(response.headers.get('content-type'),'text/plain; charset=utf-8');assert.equal(response.headers.get('content-security-policy'),canonicalPolicy);assert.equal(await response.text(),method==='HEAD'?'':'Request unavailable');}
    assert.equal(worker.assetCacheState().decodeCount,0);assert.equal(entropyCalls,2);
    for(const [name,method,status] of [['assets/game.js','GET',200],['missing.html','GET',404],['index.html','POST',405],['%00','HEAD',403]]){const response=worker.default.fetch(new Request('https://fixture.example/'+name,{method}));assert.equal(response.status,status);assert.equal(response.headers.get('content-security-policy'),canonicalPolicy);}
    assert.equal(entropyCalls,2);
  }finally{if(descriptor)Object.defineProperty(globalThis,'crypto',descriptor);else Reflect.deleteProperty(globalThis,'crypto');}
  assert.equal(worker.default.fetch(new Request('https://fixture.example/')).status,200);
});

test('HTML without an explicit script-src fails closed instead of broadening another directive',async t=>{
  const {directory}=await fixture(t);const policy="default-src 'self'; object-src 'none'";await writeFile(path.join(directory,'public/_headers'),headers.replace(canonicalPolicy,policy));await buildSitesWorker({projectDirectory:directory});const worker=await artifact(directory);
  for(const method of ['GET','HEAD']){const response=worker.default.fetch(new Request('https://fixture.example/',{method}));assert.equal(response.status,500);assert.equal(response.headers.get('content-security-policy'),policy);assert.equal(response.headers.get('cache-control'),'no-store');}
  assert.equal(worker.assetCacheState().decodeCount,0);assert.equal(worker.default.fetch(new Request('https://fixture.example/assets/game.js')).status,200);
});
test('unsupported methods and encoded traversal cannot expose project files',async t=>{
  const {directory}=await fixture(t);await buildSitesWorker({projectDirectory:directory});const worker=(await artifact(directory)).default;
  for(const [url,status] of [['/.openai/hosting.json',404],['/%E0%A4%A',400],['/%2e%2e%5cpackage.json',403],['/assets%2Fgame.js',403],['/%00',403],['/__proto__',404]]){const response=worker.fetch(new Request('https://fixture.example'+url));assert.equal(response.status,status);assert.equal(response.headers.get('cache-control'),'no-store');assert.equal(response.headers.get('x-content-type-options'),'nosniff');}
  const response=worker.fetch(new Request('https://fixture.example/',{method:'POST'}));assert.equal(response.status,405);assert.equal(response.headers.get('allow'),'GET, HEAD');
});
test('delivery content is deterministic across fresh projects and changes when security policy changes',async t=>{
  const first=await fixture(t);const second=await fixture(t);const changed=await fixture(t);await writeFile(path.join(changed.directory,'public/_headers'),headers+'\n/sw.js\n  Cache-Control: no-store\n');
  const a=await buildSitesWorker({projectDirectory:first.directory});const b=await buildSitesWorker({projectDirectory:second.directory});const c=await buildSitesWorker({projectDirectory:changed.directory});assert.equal(a.deliveryBuild,b.deliveryBuild);assert.equal(a.workerSha256,b.workerSha256);assert.notEqual(a.deliveryBuild,c.deliveryBuild);
});
test('decoded byte cache stays bounded, HEAD is lazy, and eviction does not corrupt responses',async t=>{
  const {directory,files}=await fixture(t,{large:true});await buildSitesWorker({projectDirectory:directory});const worker=await artifact(directory);
  const head=worker.default.fetch(new Request('https://fixture.example/assets/large0.webp',{method:'HEAD'}));assert.equal(head.status,200);assert.equal(worker.assetCacheState().decodeCount,0);
  for(const name of ['assets/large0.webp','assets/large1.webp','assets/large2.webp','assets/large0.webp']){assert.deepEqual(Buffer.from(await worker.default.fetch(new Request('https://fixture.example/'+name)).arrayBuffer()),files[name]);assert.ok(worker.assetCacheState().decodedBytes<=4*1024*1024);}
  assert.equal(worker.assetCacheState().decodeCount,4);
});
test('invalid input manifest and binding configuration fail while preserving static input',async t=>{
  const bad=await fixture(t);const before=await readFile(path.join(bad.directory,'dist/index.html'));await writeFile(path.join(bad.directory,'dist/offline-manifest.json'),JSON.stringify({version,files:['../private.json']}));await assert.rejects(buildSitesWorker({projectDirectory:bad.directory}),/WORKER_MANIFEST_INVALID/);assert.deepEqual(await readFile(path.join(bad.directory,'dist/index.html')),before);
  const binding=await fixture(t);await writeFile(path.join(binding.directory,'.openai/hosting.json'),JSON.stringify({project_id:'appgprj_worker_fixture',d1:{binding:'UNSUPPORTED'}}));await assert.rejects(buildSitesWorker({projectDirectory:binding.directory}),/WORKER_EMBED_ONLY_NO_BINDINGS/);assert.deepEqual(await readFile(path.join(binding.directory,'dist/index.html')),before);
});
