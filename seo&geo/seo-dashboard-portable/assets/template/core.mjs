export const finite=x=>typeof x==='number'&&Number.isFinite(x);
const DEFAULT_TRUST_PATTERN='\\b(?:reviews?|legit|scams?|trustworthy|worth it|is .+ safe|real or fake)\\b|评价|靠谱|真假';
export function brandSubtype(query,brandPattern,brandTrustPattern=DEFAULT_TRUST_PATTERN){
 const q=String(query||'');
 if(!new RegExp(brandPattern,'i').test(q))return 'non_brand';
 return brandTrustPattern&&new RegExp(brandTrustPattern,'i').test(q)?'brand_trust':'brand_nav';
}
export function pairedCompare(rowsOrCurrent,keyOrPrevious='clicks',prevOrKey='previousClicks',offsetDays=28){
 let cur=0,prev=0,pairs=0;
 if(Array.isArray(keyOrPrevious)){
  const key=prevOrKey==='previousClicks'?'clicks':prevOrKey;
  const hasDates=rowsOrCurrent.every(r=>r?.date)&&keyOrPrevious.every(r=>r?.date);
  if(hasDates){
   const prevByDate=new Map(keyOrPrevious.map(r=>[r.date,r[key]]));
   for(const r of rowsOrCurrent){
    const a=r?.[key],b=prevByDate.get(day(r.date,-offsetDays));
    if(finite(a)&&finite(b)){cur+=a;prev+=b;pairs++;}
   }
  }else{
   const len=Math.min(rowsOrCurrent.length,keyOrPrevious.length);
   for(let i=0;i<len;i++){
    const a=rowsOrCurrent[i]?.[key],b=keyOrPrevious[i]?.[key];
    if(finite(a)&&finite(b)){cur+=a;prev+=b;pairs++;}
   }
  }
 }else{
  const key=keyOrPrevious,prevKey=prevOrKey;
  for(const r of rowsOrCurrent){
   const a=r?.[key],b=r?.[prevKey];
   if(finite(a)&&finite(b)){cur+=a;prev+=b;pairs++;}
  }
 }
 return {pairs,current:pairs?cur:null,previous:pairs?prev:null,delta:pairs?delta(cur,prev,'number'):null};
}
export function delta(value,previous,type='number'){
 if(!finite(value)||!finite(previous))return null;
 if(type==='percent')return {value:(value-previous)*100,unit:'个百分点'};
 if(type==='position')return {value:value-previous,unit:'名'};
 if(previous===0)return {value:null,unit:'上期基数为 0'};
 return {value:(value-previous)/Math.abs(previous)*100,unit:'%'};
}
export function validate(data){
 if(data?.schemaVersion!==1||!['live','demo'].includes(data.mode)||!Number.isFinite(Date.parse(data.generatedAt))||!Array.isArray(data.sections))throw Error('快照头无效');
 const ids=new Set();
 for(const s of data.sections){
  if(!s.id||ids.has(s.id))throw Error('模块 ID 缺失或重复');ids.add(s.id);
  if(!['ok','partial','missing','error'].includes(s.status)||!Array.isArray(s.rows)||!Array.isArray(s.columns)||!s.title||!s.source||!s.scope||!s.timezone)throw Error(`${s.id}: 元数据不完整`);
  if(['ok','partial'].includes(s.status)){
   for(const w of [s.window,s.previousWindow])if(!w||!/^\d{4}-\d{2}-\d{2}$/.test(w.start)||!/^\d{4}-\d{2}-\d{2}$/.test(w.end)||w.start>w.end||new Date(w.start).toISOString().slice(0,10)!==w.start||new Date(w.end).toISOString().slice(0,10)!==w.end)throw Error(`${s.id}: 日期窗口无效`);
   if(!Number.isFinite(Date.parse(s.observedAt)))throw Error(`${s.id}: 缺少读取时间`);
  }
  const keys=new Set();for(const c of s.columns){if(keys.has(c.key)||!c.key||!c.label||!['text','number','percent','position','url','date'].includes(c.type))throw Error(`${s.id}: 列无效`);keys.add(c.key);}
  for(const row of s.rows)for(const c of s.columns)if(['number','percent','position'].includes(c.type))for(const k of [c.key,c.previousKey].filter(Boolean))if(row[k]!=null&&(!finite(row[k])||(c.type==='percent'&&(row[k]<0||row[k]>1))))throw Error(`${s.id}.${k}: 数值无效`);
  if(['missing','error'].includes(s.status)&&s.rows.length)throw Error(`${s.id}: 断源模块不得冒充实时值`);
 }
 return data;
}
export const day=(date,offset=0)=>new Date(Date.parse(date+'T00:00:00Z')+offset*86400000).toISOString().slice(0,10);
export function windows(end,days){return {window:{start:day(end,1-days),end},previousWindow:{start:day(end,1-days*2),end:day(end,-days)}};}
export function candidates(current,previous,config,at){
 const brand=new RegExp(config.brandPattern,'i'),out=new Map(),byQuery=new Map();
 const isPromptLike=q=>String(q||'').trim().split(/\s+/).length>=10&&/[?？]|^(how|what|why|can|should|write|explain|compare)\b/i.test(String(q||'').trim());
 const excludedPage=page=>config.excludedLocalePrefixes.some(x=>new URL(page).pathname.startsWith(x))||config.recentPageChanges.some(x=>x.page===page&&Date.parse(at)-Date.parse(x.changedAt)>=0&&Date.parse(at)-Date.parse(x.changedAt)<config.opportunities.observationDays*86400000);
 const add=(page,kind,row,extra={})=>{
  if(excludedPage(page))return;
  const prevItem=out.get(page);
  if(kind==='多页分流'&&prevItem){
   if(!prevItem.kind.includes('多页分流'))prevItem.kind+=' + 多页分流';
   prevItem.priority='P1';
   // Keep evidence & judgement consistent: if cannibalization query has >= impressions, adopt its query/metrics; otherwise append as secondary note without clobbering primary query evidence.
   if(row.impressions>=prevItem.impressions){
    prevItem.query=row.keys[0];prevItem.impressions=row.impressions;prevItem.clicks=row.clicks;prevItem.position=row.position;
    prevItem.judgement=extra.judgement||prevItem.judgement;prevItem.action=extra.action||prevItem.action;
   }else{
    prevItem.judgement=`${prevItem.judgement}；另存在${extra.judgement}`;
   }
   return;
  }
  if(!prevItem||row.impressions>prevItem.impressions)out.set(page,{page,kind,query:row.keys[0],impressions:row.impressions,clicks:row.clicks,position:row.position,priority:kind==='多页分流'?'P1':'P2',judgement:extra.judgement||'统计候选，需核验搜索意图',action:extra.action||(kind==='CTR提升'?'检查 SERP 展示、标题与搜索意图':'检查页面覆盖与内链'),prerequisite:'目标市场 SERP 与页面当前状态核验',acceptance:'完成核验并记录改动，观察 28 天',owner:'SEO 负责人',sourceUrl:page,observedAt:at});
 };
 for(const r of current){
  if(brand.test(r.keys[0])||isPromptLike(r.keys[0])||excludedPage(r.keys[1]))continue;
  if(!byQuery.has(r.keys[0]))byQuery.set(r.keys[0],[]);
  byQuery.get(r.keys[0]).push(r);
  if(r.impressions<config.opportunities.minImpressions)continue;
  if(r.position<=10&&r.clicks/r.impressions<(r.position<=3?.05:.02))add(r.keys[1],'CTR提升',r);
  else if(r.position>3&&r.position<=20)add(r.keys[1],'排名推进',r);
 }
 for(const [q,rows] of byQuery.entries()){
  if(rows.length<2)continue;
  const totalImp=rows.reduce((n,r)=>n+r.impressions,0);
  if(totalImp<config.opportunities.minImpressions)continue;
  const splitPages=rows.filter(r=>r.impressions/totalImp>=0.2).sort((a,b)=>b.impressions-a.impressions);
  if(splitPages.length>=2){
   const target=splitPages[0];
   add(target.keys[1],'多页分流',target,{
    judgement:`同一查询「${q}」在 ${splitPages.length} 个目标页分流曝光（合计 ${totalImp}）`,
    action:'核验搜索意图并明确唯一主力承接页，其余弱分身改内链或差异化定位',
   });
  }
 }
 return [...out.values()].sort((a,b)=>b.impressions-a.impressions);
}
