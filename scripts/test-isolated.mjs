import {mkdtemp,cp,mkdir,symlink,readdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {spawn} from 'node:child_process';
import path from 'node:path';
const root=await mkdtemp(path.join(tmpdir(),'v-inventory-tests-'));
const project=process.cwd();
try {
 // `docs` is copied too: tests assert on repository artifacts (the presentation
 // deck, the setup checklist), and a test that cannot see the file it guards is
 // worse than no test. It is markdown and HTML only.
 for(const name of ['server','src','tests','scripts','supabase','docs']) await cp(path.join(project,name),path.join(root,name),{recursive:true});
 for(const name of ['package.json','tsconfig.json','vite.config.ts']) await cp(path.join(project,name),path.join(root,name));
 await mkdir(path.join(root,'data'));
 await symlink(path.join(project,'node_modules'),path.join(root,'node_modules'),process.platform==='win32'?'junction':'dir');
 const coverage=process.argv.includes('--coverage');
 const suites=process.argv.slice(2).filter(a=>a!=='--coverage');if(!suites.length)suites.push('unit','integration','production_e2e');
 const files=[];
 for(const suite of suites){if(!['unit','integration','production_e2e','agent','intelligence'].includes(suite))throw new Error('Unknown test suite');for(const file of await readdir(path.join(root,'tests',suite)))if(file.endsWith('.test.ts'))files.push(path.join(root,'tests',suite,file));}
 const code=await new Promise((resolve,reject)=>{const child=spawn(process.execPath,[path.join(project,'node_modules','tsx','dist','cli.mjs'),'--test','--test-concurrency=1',...(coverage?['--experimental-test-coverage']:[]),...files],{cwd:root,env:{...process.env,NODE_ENV:'test'},stdio:'inherit'});child.on('error',reject);child.on('exit',resolve);});
 process.exitCode=Number(code || 0);
} finally {
 const absolute=path.resolve(root);
 if(path.dirname(absolute)!==path.resolve(tmpdir()) || !path.basename(absolute).startsWith('v-inventory-tests-'))throw new Error('Unsafe test cleanup target');
 await rm(absolute,{recursive:true,force:true});
}
