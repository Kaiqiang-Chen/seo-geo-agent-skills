import {readFileSync} from 'node:fs';import {validate} from './core.mjs';
try{const d=validate(JSON.parse(readFileSync(process.argv[2]||'snapshot.json','utf8')));console.log(`有效：${d.mode}，${d.sections.length} 个模块`);}catch(e){console.error(e.message);process.exitCode=1;}
