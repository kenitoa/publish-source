import {readFile,writeFile,readdir,lstat,realpath,mkdir,mkdtemp,rename} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath,URL} from 'node:url';
import {createHash} from 'node:crypto';
import {Buffer} from 'node:buffer';

export const DELIVERY_POLICY='company-idle-worker-headers-v2-nonce';
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.webmanifest':'application/manifest+json; charset=utf-8','.svg':'image/svg+xml','.webp':'image/webp','.png':'image/png','.ico':'image/x-icon'};
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
function inside(root,candidate){const relative=path.relative(root,candidate);if(relative==='..'||relative.startsWith('..'+path.sep)||path.isAbsolute(relative))throw new Error('WORKER_PATH_OUTSIDE_PROJECT');}
async function regularPath(project,filename){const info=await lstat(filename);if(info.isSymbolicLink())throw new Error('WORKER_SYMLINK_OR_SPECIAL_FILE');inside(project,await realpath(filename));if(!info.isDirectory()&&!info.isFile())throw new Error('WORKER_SYMLINK_OR_SPECIAL_FILE');return info;}
function parseHeaders(text){const rules=[];for(const line of text.split(/\r?\n/)){if(!line.trim()||line.trimStart().startsWith('#'))continue;if(/^\s/.test(line)){if(!rules.length)throw new Error('WORKER_HEADER_WITHOUT_RULE');const index=line.indexOf(':');if(index<1)throw new Error('WORKER_HEADER_INVALID');rules.at(-1)[1][line.slice(0,index).trim()]=line.slice(index+1).trim();}else{const rule=line.trim();if(!rule.startsWith('/')||rule.slice(0,-1).includes('*'))throw new Error('WORKER_HEADER_RULE_UNSUPPORTED');rules.push([rule,{}]);}}return rules;}

// Importing this module never builds or changes a project. Static projects skip.
export async function buildSitesWorker({projectDirectory=process.cwd()}={}){
  const project=await realpath(path.resolve(projectDirectory));
  const hostingPath=path.join(project,'.openai/hosting.json');await regularPath(project,hostingPath);
  const hosting=JSON.parse(await readFile(hostingPath,'utf8'));
  if(!hosting||Array.isArray(hosting)||typeof hosting.project_id!=='string'||!hosting.project_id)throw new Error('WORKER_HOSTING_INVALID');
  if(hosting.static!=null)return {status:'SKIPPED_STATIC_PROJECT',projectDirectory:project};
  if(hosting.d1!=null||hosting.r2!=null||hosting.capabilities?.length)throw new Error('WORKER_EMBED_ONLY_NO_BINDINGS');
  const input=path.join(project,'dist');if(!(await regularPath(project,input)).isDirectory())throw new Error('WORKER_DIST_NOT_DIRECTORY');
  const headerPath=path.join(project,'public/_headers');await regularPath(project,headerPath);const headerBytes=await readFile(headerPath);
  const manifestPath=path.join(input,'offline-manifest.json');await regularPath(project,manifestPath);const originalManifest=await readFile(manifestPath);const manifest=JSON.parse(originalManifest);
  if(!/^[a-f0-9]{16}$/.test(manifest.version)||!Array.isArray(manifest.files)||new Set(manifest.files).size!==manifest.files.length||manifest.files.some(name=>typeof name!=='string'||!name||name.startsWith('/')||name.includes('\\')||name.split('/').some(part=>!part||part==='.'||part==='..')))throw new Error('WORKER_MANIFEST_INVALID');
  const deliveryBuild=hash(Buffer.concat([Buffer.from(manifest.version),headerBytes,Buffer.from(DELIVERY_POLICY)])).slice(0,16);
  const entries=[];async function visit(directory,prefix=''){for(const entry of (await readdir(directory,{withFileTypes:true})).sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0)){const filename=path.join(directory,entry.name);const info=await regularPath(project,filename);const name=prefix+entry.name;if(info.isDirectory())await visit(filename,name+'/');else entries.push({name,filename});}}
  await visit(input);const table={};const inventory=[];
  for(const {name,filename} of entries){
    const original=await readFile(filename);let served=original;
    if(name==='offline-manifest.json'||name==='sw.js'){
      const text=original.toString('utf8');if(text.split(manifest.version).length!==2)throw new Error('WORKER_DELIVERY_VERSION_MARKER_INVALID');served=Buffer.from(text.replace(manifest.version,deliveryBuild));
    }
    const item={name,bytes:served.length,sourceSha256:hash(original),servedSha256:hash(served),changed:!served.equals(original),mime:mime[path.extname(name)]??'application/octet-stream'};
    inventory.push(item);table['/'+name]=[item.mime,item.bytes,served.toString('base64')];
  }
  if(!table['/index.html']||!table['/sw.js']||manifest.files.some(name=>!Object.hasOwn(table,'/'+name)))throw new Error('WORKER_MANIFEST_FILE_MISSING');
  const rules=parseHeaders(headerBytes.toString('utf8'));
  const runtime=await readFile(new URL('./sites-worker-runtime.txt',import.meta.url),'utf8');
  const deliveryInfo={sourceGameBuild:manifest.version,deliveryBuild,policyVersion:DELIVERY_POLICY,fileCount:entries.length,cacheFileCount:manifest.files.length};
  const worker='// Source game bytes remain frozen; only delivery cache versions differ.\nconst FILES=Object.freeze('+JSON.stringify(table)+');\nconst HEADER_RULES='+JSON.stringify(rules)+';\nexport const deliveryInfo='+JSON.stringify(deliveryInfo)+';\n'+runtime;
  if(Buffer.byteLength(worker)>64*1024*1024)throw new Error('WORKER_BUNDLE_EXCEEDS_64_MIB');
  // Validate every ancestor before directory rename; no recursive delete is used.
  for(const segment of ['.openai','.openai/local','.openai/local/site-builds']){const target=path.join(project,segment);inside(project,target);await mkdir(target,{recursive:true});await regularPath(project,target);}
  const builds=path.join(project,'.openai/local/site-builds');
  const stage=await mkdtemp(path.join(builds,'stage-'));const stagedDist=path.join(stage,'dist');
  await mkdir(path.join(stagedDist,'server'),{recursive:true});await mkdir(path.join(stagedDist,'.openai'),{recursive:true});
  await writeFile(path.join(stagedDist,'server/index.js'),worker);await writeFile(path.join(stagedDist,'.openai/hosting.json'),JSON.stringify(hosting)+'\n');
  const backup=path.join(builds,`${manifest.version}-${deliveryBuild}-${path.basename(stage)}-static`);inside(project,input);inside(project,backup);inside(project,stagedDist);
  await rename(input,backup);
  try{await rename(stagedDist,input);}catch(error){await rename(backup,input);throw error;}
  const report={status:'BUILT_WORKER',...deliveryInfo,projectDirectory:project,workerBytes:Buffer.byteLength(worker),workerSha256:hash(worker),sourceBytes:inventory.reduce((sum,item)=>sum+item.bytes,0),headerSha256:hash(headerBytes),headerRules:rules,unchangedFiles:inventory.filter(item=>!item.changed).length,intentionalDeliveryFiles:inventory.filter(item=>item.changed).map(item=>item.name),sourceArchive:backup,inventory};
  const reportPath=path.join(stage,'report.json');await writeFile(reportPath,JSON.stringify(report,null,2));
  return {...report,inventory:undefined,reportPath};
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{console.log(JSON.stringify(await buildSitesWorker({projectDirectory:process.argv[2]})));}
  catch(error){console.error(error instanceof Error?error.message:'WORKER_BUILD_FAILED');process.exitCode=1;}
}
