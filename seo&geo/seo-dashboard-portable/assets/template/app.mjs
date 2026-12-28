import {validate,delta,finite,pairedCompare} from './core.mjs';
const $=s=>document.querySelector(s),el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
let cfg,data,sorts={},backlinkCleanOnly=false,request=0;

function link(value){
 try{
  const u=new URL(value);
  if(!['http:','https:'].includes(u.protocol))return el('span',value);
  const a=el('a',value);a.href=u.href;a.target='_blank';a.rel='noopener noreferrer';return a;
 }catch{return el('span',value??'—');}
}
function format(v,type){
 if(v==null)return '—';
 if(type==='percent')return (v*100).toFixed(2)+'%';
 if(finite(v))return v.toLocaleString('zh-CN',{maximumFractionDigits:2});
 return String(v);
}
function scope(s){
 return `数据口径：${s.window?.start??'待接入'} 至 ${s.window?.end??'待接入'}；上期 ${s.previousWindow?.start??'—'} 至 ${s.previousWindow?.end??'—'}；${s.source}；${s.timezone}；${s.scope}；读取时间 ${s.observedAt??'—'}`;
}
function rankHeatClass(val){
 if(!finite(val))return '';
 if(val<=3)return 'heat-top3';
 if(val<=10)return 'heat-top10';
 if(val<=20)return 'heat-top20';
 return 'heat-low';
}
function chart(rows){
 if(!rows.length||!rows.every(r=>finite(r.clicks)))return null;
 const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');
 svg.setAttribute('viewBox','0 0 800 155');svg.classList.add('chart');
 svg.setAttribute('role','img');svg.setAttribute('aria-label','每日 Google 点击趋势');
 const max=Math.max(1,...rows.map(r=>r.clicks));
 const pt=(r,i)=>[24+i*752/Math.max(rows.length-1,1),115-r.clicks/max*92];
 const line=document.createElementNS(ns,'polyline');
 line.setAttribute('points',rows.map((r,i)=>pt(r,i).join(',')).join(' '));
 svg.append(line);
 rows.forEach((r,i)=>{
  const [x,y]=pt(r,i);
  const c=document.createElementNS(ns,'circle');
  c.setAttribute('cx',x);c.setAttribute('cy',y);c.setAttribute('r',r.provisional?'4':'3');
  c.setAttribute('class',r.provisional?'dot provisional':'dot');
  const tip=document.createElementNS(ns,'title');
  tip.textContent=`${r.date}：${r.clicks} 点击${r.provisional?'（未完全定稿）':''}`;
  c.append(tip);svg.append(c);
 });
 for(const [x,t] of [[24,rows[0].date],[690,rows.at(-1).date]]){
  const label=document.createElementNS(ns,'text');
  label.setAttribute('x',x);label.setAttribute('y',142);label.textContent=t;svg.append(label);
 }
 return svg;
}
function nextDemoLabel(){return data?.mode==='demo'?'演示样例':'已接入';}

function render(){
 $('#content').replaceChildren();$('#nav').replaceChildren();if(!data)return;
 const q=$('#filter').value.toLowerCase();
 const spamCap=cfg?.backlinkQuality?.spamScoreThreshold??60;
 for(const s of data.sections){
  if(cfg.disabledModules.includes(s.id))continue;
  const section=el('section');section.id=s.id;
  const nav=el('a',s.title);nav.href='#'+s.id;$('#nav').append(nav);
  const head=el('div',null,'section-head');
  head.append(el('h2',s.title));
  const age=(Date.now()-Date.parse(s.observedAt))/86400000;
  head.append(el('span',({ok:nextDemoLabel(),partial:'覆盖不完整',missing:'未接入',error:'读取失败'})[s.status]+(age>cfg.freshnessDays?' · 快照较旧':''),'badge'+(s.status!=='ok'||age>cfg.freshnessDays?' warn':'')));
  section.append(head);

  let rows=s.rows.filter(r=>!q||Object.values(r).some(v=>String(v??'').toLowerCase().includes(q)));
  if(s.id==='backlinks'&&rows.length){
   const bar=el('div',null,'sub-controls');
   const btn=el('button',backlinkCleanOnly?`已过滤：仅有效高质 Dofollow（spam < ${spamCap}）· 点此显示全部`:`一键筛选：仅有效高质 Dofollow（过滤 nofollow 与 spam ≥ ${spamCap}）`,backlinkCleanOnly?'pill active':'pill');
   btn.type='button';
   btn.onclick=()=>{backlinkCleanOnly=!backlinkCleanOnly;render();};
   bar.append(btn);section.append(bar);
   if(backlinkCleanOnly){
    rows=rows.filter(r=>{
     const f=String(r.follow||'').toLowerCase();
     const st=String(r.status||'').toUpperCase();
     return st!=='LOST'&&(f==='dofollow'||f==='follow')&&finite(r.spamScore)&&r.spamScore<spamCap;
    });
   }
  }
  if(s.id==='daily'){
   const pc=pairedCompare(rows,'clicks','previousClicks');
   if(pc.pairs){
    const sign=pc.delta?.value>0?'+':'';
    const pct=pc.delta?.value!=null?`${sign}${pc.delta.value.toFixed(2)}%`:(pc.delta?.unit??'—');
    section.append(el('p',`同日配对统计（已跳过缺失日，不补 0）：有效配对 ${pc.pairs} 天 · 本期 ${pc.current} vs 上期 ${pc.previous}（${pct}）`,'statline'));
   }
   const c=chart(rows);if(c)section.append(c);
  }
  if(s.id==='actions'&&rows.length){
   const grid=el('div',null,'action-grid');
   for(const kind of ['anomaly','opportunity']){
    const col=el('div');col.append(el('h3',kind==='anomaly'?'异常与改进 · Top 3':'机会与跟进 · Top 3'));
    const list=rows.filter(r=>r.kind===kind).slice(0,3);
    if(!list.length)col.append(el('p','暂无足够证据，不凑结论'));
    for(const r of list){
     const item=el('article',null,'action-item');item.append(el('strong',`${r.priority} · ${r.title}`));
     for(const [key,label] of [['evidence','证据'],['judgement','判断'],['action','动作'],['prerequisite','前置条件'],['acceptance','验收'],['owner','负责人']])item.append(el('p',`${label}：${r[key]??'待补'}`));
     item.append(link(r.sourceUrl));col.append(item);
    }
    grid.append(col);
   }
   section.append(grid);
  }else if(!rows.length){
   section.append(el('div',s.status==='ok'?'当前筛选无记录':'暂无可展示的数据；请接入对应来源','empty'));
  }else{
   const order=sorts[s.id];
   if(order)rows=[...rows].sort((a,b)=>{const x=a[order.key],y=b[order.key];if(x==null)return y==null?0:1;if(y==null)return -1;return (finite(x)&&finite(y)?x-y:String(x).localeCompare(String(y)))*order.dir;});
   const wrap=el('div',null,'scroll'),table=el('table'),thead=el('thead'),tr=el('tr');
   for(const c of s.columns){
    const th=el('th'),button=el('button',c.label+(order?.key===c.key?(order.dir===1?' ↑':' ↓'):''));
    button.onclick=()=>{sorts[s.id]={key:c.key,dir:order?.key===c.key?-order.dir:-1};render();};
    th.setAttribute('aria-sort',order?.key===c.key?(order.dir===1?'ascending':'descending'):'none');
    th.append(button);tr.append(th);
   }
   thead.append(tr);table.append(thead);
   const body=el('tbody');
   for(const r of rows){
    const tr=el('tr');
    if(String(r.group||'').startsWith('A'))tr.classList.add('row-group-a');
    if(String(r.metric||'').includes('≈'))tr.classList.add('row-approx');
    for(const c of s.columns){
     const td=el('td');
     if(s.id==='keyword_ranks'&&c.type==='position'){const hc=rankHeatClass(r[c.key]);if(hc)td.classList.add(hc);}
     td.append(c.type==='url'?link(r[c.key]):el('span',format(r[c.key],c.type)));
     if(c.previousKey){
      const d=delta(r[c.key],r[c.previousKey],c.type);
      const sign=d?.value>0?'+':'';
      const good=d?.value!=null&&d.value!==0?((c.higherIsBetter??c.type!=='position')?d.value>0:d.value<0):null;
      td.append(el('small',d?d.value==null?d.unit:`环比 ${sign}${d.value.toFixed(2)}${d.unit}`:'环比 —',good==null?'':good?'good':'bad'));
     }
     tr.append(td);
    }
    body.append(tr);
   }
   table.append(body);wrap.append(table);section.append(wrap);
  }
  section.append(el('blockquote',scope(s),'scope'));
  $('#content').append(section);
 }
}

async function load(){
 const id=++request;$('#notice').textContent='读取中…';data=null;render();
 try{
  const mode=$('#mode').value;
  const r=await fetch('/'+mode+'.json');
  if(!r.ok)throw Error(await r.text());
  const next=validate(await r.json());
  if(id!==request)return;
  if(mode==='snapshot'&&(next.mode!=='live'||next.companyDomain!==cfg.domain))throw Error('真实快照必须标记 live 且 companyDomain 与当前域名一致，禁止跨公司混用');
  data=next;
  $('#notice').textContent=next.mode==='demo'
   ?'演示模式 · 以下数字全部为虚构样例，不代表当前或任何公司的经营数据。'
   :'真实快照 · 各模块按自己的来源窗口展示；未接入模块保持空白。';
  $('#meta').textContent='快照生成于 '+new Date(next.generatedAt).toLocaleString('zh-CN');
  render();
 }catch(e){
  if(id!==request)return;
  $('#notice').textContent='无法加载：'+e.message;$('#meta').textContent='';
 }
}

$('#glossary-btn').onclick=()=>{$('#glossary').hidden=!$('#glossary').hidden;};
$('#theme-btn').onclick=()=>{document.documentElement.classList.toggle('dark');};

try{
 cfg=await(await fetch('/company.json')).json();
 $('#title').textContent=cfg.company+' · SEO / GEO';
 $('#company').textContent=`${cfg.domain} · ${cfg.market} / ${cfg.language} · 独立数据源与可追溯口径`;
 const capEl=$('#spam-cap-val');if(capEl)capEl.textContent=String(cfg?.backlinkQuality?.spamScoreThreshold??60);
 $('#mode').onchange=load;$('#refresh').onclick=load;$('#filter').oninput=render;
 await load();
}catch(e){$('#notice').textContent='配置错误：'+e.message;}
