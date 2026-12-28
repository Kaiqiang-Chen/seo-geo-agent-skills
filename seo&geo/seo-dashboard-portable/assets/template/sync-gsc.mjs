import {readFile,writeFile,rename} from 'node:fs/promises';import crypto from 'node:crypto';import {pathToFileURL} from 'node:url';import {windows,day,validate,candidates,brandSubtype} from './core.mjs';
const here=new URL('./',import.meta.url);
export async function paged(query,body,maxRows){let rows=[],truncated=false;for(let startRow=0;startRow<maxRows;){const size=Math.min(25000,maxRows-startRow);const d=await query({...body,rowLimit:size,startRow});const chunk=d.rows??[];rows.push(...chunk);startRow+=chunk.length;if(chunk.length<size)return {rows,truncated};if(startRow>=maxRows)truncated=true;}return {rows,truncated};}
async function jsonFetch(url,options){for(let n=0;n<3;n++){const r=await fetch(url,{...options,signal:AbortSignal.timeout(30000)});if(r.ok)return r.json();if((r.status===429||r.status>=500)&&n<2){await new Promise(resolve=>setTimeout(resolve,1000*(n+1)));continue;}throw Error(`Google API HTTP ${r.status}`);}throw Error('Google API unavailable');}
export async function sync(){
 const c=JSON.parse(await readFile(new URL('company.json',here),'utf8'));
 if(!process.env.GSC_SERVICE_ACCOUNT_FILE)throw Error('请设置 GSC_SERVICE_ACCOUNT_FILE，指向新公司服务账号 JSON');
 if(!Number.isInteger(c.gsc.days)||c.gsc.days<1||c.gsc.days>90||!Number.isInteger(c.gsc.maxRows)||c.gsc.maxRows<1)throw Error('days 必须 1..90，maxRows 必须正整数');
 new RegExp(c.brandPattern,'i');
 const sa=JSON.parse(await readFile(process.env.GSC_SERVICE_ACCOUNT_FILE,'utf8')),now=Math.floor(Date.now()/1000);
 const b64=v=>Buffer.from(JSON.stringify(v)).toString('base64url');
 const input=b64({alg:'RS256',typ:'JWT'})+'.'+b64({iss:sa.client_email,scope:'https://www.googleapis.com/auth/webmasters.readonly',aud:'https://oauth2.googleapis.com/token',iat:now,exp:now+3600});
 const assertion=input+'.'+crypto.createSign('RSA-SHA256').update(input).sign(sa.private_key,'base64url');
 const auth=await jsonFetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion})});
 const filters=c.gsc.country?{dimensionFilterGroups:[{filters:[{dimension:'country',operator:'equals',expression:c.gsc.country}]}]}:{};
 const query=body=>jsonFetch('https://searchconsole.googleapis.com/webmasters/v3/sites/'+encodeURIComponent(c.gsc.property)+'/searchAnalytics/query',{method:'POST',headers:{Authorization:'Bearer '+auth.access_token,'Content-Type':'application/json'},body:JSON.stringify({type:'web',dataState:'final',...filters,...body})});
 const today=new Date().toISOString().slice(0,10);const recent=await query({startDate:day(today,-14),endDate:today,dimensions:['date'],rowLimit:30});
 const dates=(recent.rows??[]).map(r=>r.keys[0]).sort();if(!dates.length)throw Error('最近 14 天没有最终数据，未修改旧快照');
 const range=windows(dates.at(-1),c.gsc.days),at=new Date().toISOString(),sections=[];
 const meta=(id,title,status='ok')=>({id,title,status,source:`Google Search Console · ${c.gsc.property} · ${c.gsc.country||'全部市场'}`,observedAt:at,...range,timezone:'America/Los_Angeles',scope:'Google 自然搜索；API 可见数据，匿名查询及平台行数限制另计',columns:[],rows:[]});
 const pair=async dimensions=>{
  const one=async w=>paged(query,{startDate:w.start,endDate:w.end,dimensions},dimensions.length?c.gsc.maxRows:1);
  const [a,b]=await Promise.all([one(range.window),one(range.previousWindow)]);if(!dimensions.length){a.truncated=false;b.truncated=false;}return {a,b};
 };
 const kinds=[['totals',[]],['queries',['query']],['pages',['page']],['pairs',['query','page']],['daily',['date']]];
 const results=await Promise.allSettled(kinds.map(([,dims])=>pair(dims)));const sources=Object.fromEntries(kinds.map(([k],i)=>[k,results[i]]));
 if(Object.values(sources).every(r=>r.status==='rejected'))throw Error('GSC 全部业务查询均失败，已保留旧快照不覆盖');
 const numeric=[{key:'clicks',label:'点击',type:'number',previousKey:'previousClicks'},{key:'impressions',label:'曝光',type:'number',previousKey:'previousImpressions'},{key:'ctr',label:'CTR',type:'percent',previousKey:'previousCtr'},{key:'position',label:'排名',type:'position',previousKey:'previousPosition',higherIsBetter:false}];
 for(const [id,key,title] of [['overview','totals','搜索表现'],['queries','queries','搜索词分布'],['pages','pages','页面流量'],['daily','daily','每日搜索趋势']]){
  const result=sources[key],s=meta(id,title);if(result.status==='rejected'){s.status='error';s.scope+='；此模块请求失败，未填入 0';sections.push(s);continue;}
  const {a,b}=result.value;if(a.truncated||b.truncated){s.status='partial';s.scope+='；达到配置行数上限，明细不完整';}
  const prev=new Map(b.rows.map(r=>[r.keys?.join('|')??'total',r]));
  const keycol=id==='daily'?'date':id==='pages'?'page':id==='queries'?'query':'metric';s.columns=[{key:keycol,label:{date:'日期',page:'页面',query:'查询词',metric:'指标'}[keycol],type:id==='pages'?'url':'text'},...numeric];
  if(id==='pages')s.columns.splice(1,0,{key:'category',label:'类型',type:'text'});
  if(id==='queries')s.columns.splice(1,0,{key:'brand',label:'品牌分类',type:'text'});
  s.rows=a.rows.map(r=>{const label=r.keys?.[0]??'Google 总量';let p=prev.get(r.keys?.join('|')??'total');if(id==='daily')p=prev.get(day(label,-c.gsc.days));const fallback=key==='totals'?(b.truncated?null:0):null;const o={[keycol]:label,clicks:r.clicks,impressions:r.impressions,ctr:r.ctr,position:r.impressions?r.position:null,previousClicks:p?.clicks??fallback,previousImpressions:p?.impressions??fallback,previousCtr:p?.ctr??null,previousPosition:p?.impressions?p.position:null};
   if(id==='queries')o.brand=new RegExp(c.brandPattern,'i').test(label)?'品牌':'非品牌（命名查询）';if(id==='pages'){let path;try{path=new URL(label).pathname;}catch{path=label;}o.category=c.pageTypes.find(t=>new RegExp(t.pattern).test(path))?.name??'其他';}return o;});
  if(id==='daily')s.rows.sort((a,b)=>a.date.localeCompare(b.date));sections.push(s);
 }
 const opp=meta('opportunities','GSC 可行动候选');opp.columns=[{key:'priority',label:'优先级',type:'text'},{key:'kind',label:'类型',type:'text'},{key:'page',label:'页面',type:'url'},{key:'query',label:'查询',type:'text'},...numeric.slice(0,2),{key:'action',label:'建议核验',type:'text'}];
 const pr=sources.pairs;if(pr.status==='fulfilled'){opp.rows=candidates(pr.value.a.rows,pr.value.b.rows,c,at);opp.status=pr.value.a.truncated||pr.value.b.truncated?'partial':'ok';opp.scope+='；启发式候选：低 CTR/排名推进；按页面去重；品牌、非目标语言路径及最近修改页面排除；无语言维度保证';}else{opp.status='error';}
 sections.push(opp);
 // Add named-query brand split + read-only brand_nav vs brand_trust subtype split (without altering non-brand total).
 const qr=sources.queries;
 const summary=meta('brand','品牌 / 非品牌命名查询（含信任验证拆分）');summary.columns=[{key:'metric',label:'查询类型',type:'text'},...numeric];
 if(qr.status==='fulfilled'){
  const aggregate=(rows,pred)=>{const chosen=rows.filter(r=>pred(r.keys[0]));const clicks=chosen.reduce((n,r)=>n+r.clicks,0),impressions=chosen.reduce((n,r)=>n+r.impressions,0);return {clicks,impressions,ctr:impressions?clicks/impressions:null,position:impressions?chosen.reduce((n,r)=>n+r.position*r.impressions,0)/impressions:null};};
  const specs=[
   ['品牌命名查询',q=>brandSubtype(q,c.brandPattern,c.brandTrustPattern)!=='non_brand'],
   ['非品牌命名查询',q=>brandSubtype(q,c.brandPattern,c.brandTrustPattern)==='non_brand'],
   ['↳ 品牌导航（brand_nav）',q=>brandSubtype(q,c.brandPattern,c.brandTrustPattern)==='brand_nav'],
   ['↳ 品牌信任验证（brand_trust）',q=>brandSubtype(q,c.brandPattern,c.brandTrustPattern)==='brand_trust'],
  ];
  summary.rows=specs.map(([label,pred])=>{const a=aggregate(qr.value.a.rows,pred),p=aggregate(qr.value.b.rows,pred);return {metric:label,...a,previousClicks:p.clicks,previousImpressions:p.impressions,previousCtr:p.ctr,previousPosition:p.position};});
  summary.status=qr.value.a.truncated||qr.value.b.truncated?'partial':'ok';summary.scope+='；仅可见命名查询，不把匿名查询差额归非品牌；品牌信任验证（reviews/legit/scam等）只读拆自品牌，不改非品牌总计；排名为曝光加权平均';
 }else{
  summary.status='error';summary.scope+='；此模块依赖的搜索词请求失败，未沿用旧快照也未填入 0';
 }
 sections.push(summary);
 // Aggregate pages by company.pageTypes for quick page-type breakdown
 const pgr=sources.pages;
 const ptSec=meta('page_types','页面类型拆解（GSC）');
 ptSec.columns=[{key:'category',label:'页面类型',type:'text'},{key:'activePages',label:'活跃页数',type:'number',previousKey:'previousActivePages'},...numeric];
 if(pgr.status==='fulfilled'){
  const bucket=rows=>{
   const m=new Map();
   for(const r of rows){
    let p;try{p=new URL(r.keys[0]).pathname;}catch{p=r.keys[0];}
    const cat=c.pageTypes.find(t=>new RegExp(t.pattern).test(p))?.name??'其他';
    const cur=m.get(cat)||{pages:0,clicks:0,impressions:0,posSum:0};
    cur.pages++;cur.clicks+=r.clicks;cur.impressions+=r.impressions;cur.posSum+=r.position*r.impressions;
    m.set(cat,cur);
   }
   return m;
  };
  const curM=bucket(pgr.value.a.rows),prevM=bucket(pgr.value.b.rows);
  const allCats=[...new Set([...curM.keys(),...prevM.keys()])];
  const curTrunc=pgr.value.a.truncated,prevTrunc=pgr.value.b.truncated;
  ptSec.rows=allCats.map(cat=>{
   const a=curM.get(cat),p=prevM.get(cat);
   const af=curTrunc?null:0,pf=prevTrunc?null:0;
   return {category:cat,activePages:a?a.pages:af,previousActivePages:p?p.pages:pf,clicks:a?a.clicks:af,previousClicks:p?p.clicks:pf,impressions:a?a.impressions:af,previousImpressions:p?p.impressions:pf,ctr:a&&a.impressions?a.clicks/a.impressions:null,previousCtr:p&&p.impressions?p.clicks/p.impressions:null,position:a&&a.impressions?a.posSum/a.impressions:null,previousPosition:p&&p.impressions?p.posSum/p.impressions:null};
  }).sort((x,y)=>(y.clicks??-1)-(x.clicks??-1));
  ptSec.status=pgr.value.a.truncated||pgr.value.b.truncated?'partial':'ok';
  ptSec.scope+='；按 company.json pageTypes 聚合；排名为曝光加权平均';
 }else{
  ptSec.status='error';ptSec.scope+='；依赖页面流量请求失败，未填入 0';
 }
 sections.push(ptSec);
 const actions=meta('actions','核心巡检与行动建议');actions.columns=[{key:'title',label:'事项',type:'text'}];actions.rows=opp.rows.slice(0,3).map(r=>({...r,source:'gsc',kind:'opportunity',title:r.kind+' · '+new URL(r.page).pathname,evidence:`${r.query}：${r.impressions} 曝光 / ${r.clicks} 点击 / 排名 ${r.position.toFixed(1)}`}));
 for(const s of sections.filter(s=>s.status==='error'||s.status==='partial').slice(0,3))actions.rows.push({source:'gsc',kind:'anomaly',priority:'P1',title:s.title+'数据覆盖需检查',evidence:s.status,judgement:'当前来源不足以支持完整判断',action:'检查权限、配额、分页上限及上游状态',prerequisite:'有效只读权限',acceptance:'读回相同窗口且来源状态为 ok',owner:'数据负责人',sourceUrl:'https://search.google.com/search-console',observedAt:at});
 if(opp.status==='error')actions.status='partial';sections.push(actions);
 for(const [id,title] of [['scoreboard','核心指标摘要（A/B 分区）'],['organic_share','自然搜索占全站比例'],['channels','SEO 渠道转化'],['distribution','多平台内容分发'],['goals','目标与进度'],['referrals','站外引荐转化'],['backlinks','引用域名得失与质量'],['landing','站内自然搜索落地页'],['engines','搜索引擎构成'],['geo','GEO / AI 引荐'],['geo_consensus','GEO 多轮采样共识与引用'],['keyword_ranks','核心关键词多期追踪'],['keywords','自然排名关键词'],['visibility','站外可见性'],['indexing','收录覆盖'],['cwv','Core Web Vitals']]){const s=meta(id,title,'missing');s.source='待接入';s.observedAt=null;s.scope='该来源未接入，没有借用演示值或 GSC 代替';sections.push(s);}
 // Keep separately integrated sources (including non-GSC modules, health, suppressedSources) only for this exact company and live mode.
 let oldSnapshot=null;
 try{
  const raw=await readFile(new URL('snapshot.json',here),'utf8');
  oldSnapshot=validate(JSON.parse(raw));
 }catch(e){
  if(e?.code!=='ENOENT')throw Error(`现有 snapshot.json 损坏或校验失败，已中止同步避免覆盖：${e.message}`);
 }
 const GSC_OWNED_IDS=new Set(['overview','queries','pages','page_types','daily','opportunities','brand','actions']);
 const extraHeader={};
 if(oldSnapshot?.mode==='live'&&oldSnapshot.companyDomain===c.domain){
  const seenIds=new Set(sections.map(s=>s.id));
  for(let i=0;i<sections.length;i++)if(sections[i].status==='missing'&&!GSC_OWNED_IDS.has(sections[i].id)){
   const existing=oldSnapshot.sections.find(s=>s.id===sections[i].id);
   if(existing&&existing.status!=='missing')sections[i]=existing;
  }
  for(const existing of oldSnapshot.sections){
   if(!seenIds.has(existing.id)&&!GSC_OWNED_IDS.has(existing.id)&&existing.status!=='missing'){sections.push(existing);seenIds.add(existing.id);}
  }
  // Preserve non-GSC adapter action items so other sources' insights are not wiped out on GSC sync.
  const oldActions=oldSnapshot.sections.find(s=>s.id==='actions');
  if(oldActions&&Array.isArray(oldActions.rows)){
   const nonGscActions=oldActions.rows.filter(r=>r.source&&r.source!=='gsc');
   if(nonGscActions.length)actions.rows.push(...nonGscActions);
  }
  if(oldSnapshot.health!==undefined)extraHeader.health=oldSnapshot.health;
  if(oldSnapshot.suppressedSources!==undefined)extraHeader.suppressedSources=oldSnapshot.suppressedSources;
 }
 const snapshot=validate({schemaVersion:1,mode:'live',companyDomain:c.domain,generatedAt:at,...extraHeader,sections});
 await writeFile(new URL('snapshot.json.tmp',here),JSON.stringify(snapshot,null,2));await rename(new URL('snapshot.json.tmp',here),new URL('snapshot.json',here));console.log(`已更新真实快照，${range.window.start} 至 ${range.window.end}，${sections.filter(s=>s.status==='ok').length} 个正常模块`);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)sync().catch(e=>{console.error(e.message);process.exitCode=1;});
