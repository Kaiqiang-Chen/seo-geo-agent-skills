import test from 'node:test';import assert from 'node:assert/strict';import {mkdtemp,cp,writeFile,readFile} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';import {pathToFileURL} from 'node:url';import {generateKeyPairSync} from 'node:crypto';
test('mock GSC: final equal windows, brand split, missing rows, isolated source errors, no demo contamination',async()=>{
 const folder=await mkdtemp(join(tmpdir(),'seo-dashboard-test-'));
 for(const f of ['sync-gsc.mjs','core.mjs','company.json'])await cp(new URL(f,import.meta.url),join(folder,f));
 const cfg=JSON.parse(await readFile(join(folder,'company.json'),'utf8'));
 cfg.domain='example.com';cfg.brandPattern='\\bexample\\b';cfg.gsc={...cfg.gsc,property:'sc-domain:example.com',country:'usa',days:28,maxRows:25000};
 await writeFile(join(folder,'company.json'),JSON.stringify(cfg,null,2));
 await writeFile(join(folder,'snapshot.json'),JSON.stringify({schemaVersion:1,mode:'live',companyDomain:'example.com',generatedAt:'2026-09-14T00:00:00Z',health:{gsc:'ok'},suppressedSources:[],sections:[{id:'gtm-overview',title:'GTM 总览',status:'ok',source:'GA4',observedAt:'2026-09-14T00:00:00Z',window:{start:'2026-09-14',end:'2026-09-14'},previousWindow:{start:'2026-09-13',end:'2026-09-13'},timezone:'UTC',scope:'test',columns:[{key:'metric',label:'指标',type:'text'}],rows:[{metric:'Total'}]}]}));
 const {privateKey}=generateKeyPairSync('rsa',{modulusLength:2048});const sa=join(folder,'test-sa.json');await writeFile(sa,JSON.stringify({client_email:'test@example.invalid',private_key:privateKey.export({format:'pem',type:'pkcs8'})}));
 const original=globalThis.fetch,old=process.env.GSC_SERVICE_ACCOUNT_FILE;process.env.GSC_SERVICE_ACCOUNT_FILE=sa;let count=0;
 globalThis.fetch=async(url,options)=>{
  count++;if(String(url).includes('oauth2'))return Response.json({access_token:'test-only'});
  const b=JSON.parse(options.body);assert.equal(b.dataState,'final');assert.equal(b.dimensionFilterGroups[0].filters[0].expression,'usa');
  if(b.dimensions.length===1&&b.dimensions[0]==='date'&&b.rowLimit===30)return Response.json({rows:[{keys:['2026-09-14'],clicks:2}]});
  if(b.dimensions.join(',')==='page')return new Response('',{status:403});
  if(b.startRow>0)return Response.json({rows:[]});
  const before=b.endDate<'2026-09-01';
  if(!b.dimensions.length)return Response.json({rows:[{clicks:before?10:20,impressions:1000,ctr:before?.01:.02,position:5}]});
  if(b.dimensions.join(',')==='query')return Response.json({rows:before?[{keys:['example'],clicks:5,impressions:100,ctr:.05,position:3}]:[{keys:['example'],clicks:8,impressions:200,ctr:.04,position:3},{keys:['generic'],clicks:2,impressions:500,ctr:.004,position:8}]});
  if(b.dimensions.length===2)return Response.json({rows:[{keys:['generic','https://example.com/tools/sample'],clicks:2,impressions:500,ctr:.004,position:8}]});
  return Response.json({rows:[{keys:[before?'2026-08-17':'2026-09-14'],clicks:2,impressions:500,ctr:.004,position:8}]});
 };
 try{const {sync}=await import(pathToFileURL(join(folder,'sync-gsc.mjs')));await sync();const d=JSON.parse(await readFile(join(folder,'snapshot.json'),'utf8'));assert.equal(d.mode,'live');assert.equal(d.sections.find(s=>s.id==='pages').status,'error');assert.equal(d.sections.find(s=>s.id==='channels').rows.length,0);assert.equal(d.sections.find(s=>s.id==='queries').rows.find(r=>r.query==='generic').previousClicks,null);assert.equal(d.sections.find(s=>s.id==='brand').rows[1].clicks,2);assert.equal(d.sections.find(s=>s.id==='overview').rows[0].clicks,20);assert.ok(d.sections.find(s=>s.id==='actions').rows.some(r=>r.kind==='anomaly'));assert.ok(d.sections.find(s=>s.id==='gtm-overview'),'preserves non-GSC live sections');assert.deepEqual(d.health,{gsc:'ok'});assert.ok(count<20);
 }finally{globalThis.fetch=original;if(old===undefined)delete process.env.GSC_SERVICE_ACCOUNT_FILE;else process.env.GSC_SERVICE_ACCOUNT_FILE=old;}
 console.log('Mock artifacts (synthetic credentials only): '+folder);
});
