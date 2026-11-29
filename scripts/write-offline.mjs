import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';

async function files(directory,prefix='') {
  const entries=await readdir(directory,{withFileTypes:true});const result=[];
  for(const entry of entries){const relative=prefix+entry.name;if(entry.isDirectory())result.push(...await files(path.join(directory,entry.name),relative+'/'));else if(!['sw.js','offline-manifest.json','_headers'].includes(entry.name))result.push(relative);}
  return result;
}
const paths=(await files('dist')).sort();
const digest=createHash('sha256');
for(const file of paths){digest.update(file);digest.update(await readFile(path.join('dist',file)));}
const version=digest.digest('hex').slice(0,16);
await writeFile('dist/offline-manifest.json',JSON.stringify({version,files:paths},null,2));
const worker=await readFile('dist/sw.js','utf8');
if(!worker.includes('__COMPANY_IDLE_CACHE_VERSION__'))throw new Error('Offline worker version marker is missing');
await writeFile('dist/sw.js',worker.replace('__COMPANY_IDLE_CACHE_VERSION__',version));
console.log(JSON.stringify({offlineVersion:version,offlineFiles:paths.length}));
// Hosting adaptation runs after the static game is complete. The existing
// package metadata and browser application bytes remain unchanged.
if (!process.argv.includes('--static-only')) {
  const { buildSitesWorker } = await import('./build-sites-worker.mjs');
  console.log(JSON.stringify(await buildSitesWorker()));
}
