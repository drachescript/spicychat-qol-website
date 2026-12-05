(()=>{
/* Release parsing is DOM-independent for regression tests. */
function parse(md){
 const entries=[];let row=null,cat=null,fence=null;
 for(const line of String(md||"").replace(/\r/g,"").split("\n")){
  const fm=line.match(/^\s{0,3}(`{3,}|~{3,})/);
  if(fm){if(!fence)fence=fm[1][0];else if(fence===fm[1][0])fence=null;}
  const m=!fence&&line.match(/^##\s+(.+?)\s*#*\s*$/);
  if(m){row={title:m[1],lines:[],categories:[]};entries.push(row);cat=null;continue;}
  const c=!fence&&line.match(/^###\s+(.+?)\s*#*\s*$/);
  if(row&&c){cat={title:c[1],lines:[]};row.categories.push(cat);continue;}
  if(row)(cat||row).lines.push(line);
 }
 return entries;
}

function version(title){const m=title.match(/^\s*\[?v?(\d+(?:\.\d+){1,})\b/i);return m?m[1].split(".").map(Number):null;}

function isArchive(row){const v=version(row.title);return !v||v[0]===0&&v[1]<3;}

function key(row){
 const v=version(row.title);
 if(!v)return row.title.toLowerCase().trim();
 // A hotfix or other distinctly titled entry can share a numeric version.
 const suffix=row.title.replace(/^\s*\[?v?\d+(?:\.\d+){1,}\]?/i,"").trim().toLowerCase().replace(/\s+/g," ");
 return v.join(".")+(suffix?" "+suffix:"");
}

function merge(current,archive){const map=new Map();for(const r of [...current,...archive])if(!map.has(key(r)))map.set(key(r),r);return [...map.values()].sort((a,b)=>{const av=version(a.title),bv=version(b.title);if(!av||!bv)return av?-1:bv?1:0;for(let i=0;i<Math.max(av.length,bv.length);i++){const d=(bv[i]||0)-(av[i]||0);if(d)return d;}return 0;});}

function matches(row,q){return [row.title,...row.lines,...row.categories.flatMap(c=>[c.title,...c.lines])].join("\n").toLowerCase().includes(q.trim().toLowerCase());}
const model={parse,version,isArchive,key,merge,matches};
if(typeof module!=="undefined")module.exports=model;

if(typeof window!=="undefined")window.SQOLChangelog={...model,mount(host){
  const search=document.querySelector('[data-changelog-search]');
  const state=document.querySelector('[data-source-state="changelog"]');
  const archiveButton=document.querySelector('[data-changelog-archive]');
  const expand=document.querySelector('[data-changelog-expand]');
  const collapse=document.querySelector('[data-changelog-collapse]');
  const modes=[...document.querySelectorAll('[data-changelog-mode]')];
  const count=document.querySelector('[data-changelog-count]');
  const cache=new Map();
  let active='stable', generation=0, data=null, timer;
  const q=()=>search.value.trim().toLowerCase();
  const modeData=project=>{
    if(!cache.has(project))cache.set(project,{current:[],archive:[],loaded:false,legacyLoaded:false});
    return cache.get(project);
  };
  function sourceLabel(source){return source==='fallback'?'bundled snapshot':source==='combined'?'included in the main file':'GitHub';}
  function updateStatus(){
    if(!data)return;
    state.textContent=(active==='stable'?'Published release':'Development (may be unreleased)')+
      ': '+sourceLabel(data.currentSource)+(data.legacyLoaded?' · Archive: '+sourceLabel(data.legacySource):' · Archive not yet loaded')+
      (data.archiveError?' · Archive unavailable; retry or open GitHub.':'');
    state.className='source-state '+(data.currentSource==='fallback'||data.archiveError||data.legacySource==='fallback'?'fallback':'live');
    archiveButton.textContent=data.legacyLoaded?'Archived history loaded':data.job?'Loading archived history…':data.archiveError?'Retry archived history':'Load archived history (v0.2.x & earlier)';
    archiveButton.disabled=data.legacyLoaded||!!data.job;
  }
  function createDetails(row){
    const el=document.createElement('details');el.className='release';
    el.id='release-'+key(row).replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
    const summary=document.createElement('summary');summary.textContent=row.title;el.append(summary);
    const body=document.createElement('div');body.className='release-body';
    body.innerHTML=SQOLMarkdown.render(row.lines.join('\n'));
    for(const cat of row.categories){
      const item=document.createElement('details');item.className='release-category';
      const title=document.createElement('summary');title.textContent=cat.title;
      const content=document.createElement('div');content.className='category-body';content.innerHTML=SQOLMarkdown.render(cat.lines.join('\n'));
      item.append(title,content);body.append(item);
    }
    el.append(body);return el;
  }
  function render({initial=false,openAll=false}={}){
    if(!data?.loaded)return;
    const prev=new Map([...host.querySelectorAll('.release')].map(el=>[el.id,{open:el.open,cats:[...el.querySelectorAll('.release-category')].map(x=>x.open)}]));
    const items=merge(data.current.filter(r=>!isArchive(r)),data.legacyLoaded?data.archive:[]);
    const term=q();let shown=0;
    const fragment=document.createDocumentFragment();
    for(const row of items){
      const el=createDetails(row);const saved=prev.get(el.id);
      const visible=!term||matches(row,term);el.hidden=!visible;
      if(visible)shown++;
      el.open=openAll||!!term&&visible||(saved?saved.open:initial&&shown===1);
      [...el.querySelectorAll('.release-category')].forEach((cat,i)=>{
        cat.open=openAll||(!!term&&visible&&cat.textContent.toLowerCase().includes(term))||(saved?saved.cats[i]:initial&&shown===1);
      });
      fragment.append(el);
    }
    host.replaceChildren(fragment);
    count.textContent=shown+' release entries'+(term?' match your search':'')+(data.legacyLoaded?'':' · archive not loaded');
    if(!shown){const p=document.createElement('p');p.className='loading-card';p.textContent=data.legacyLoaded?'No matching releases.':'No matching current releases. Older history may contain matches.';host.append(p);}
    updateStatus();
  }
  async function loadArchive(){
    if(!data?.loaded||data.legacyLoaded)return;
    if(data.job)return data.job;
    const target=data, project=active;
    // Store a promise per channel so quick channel switches cannot mix results.
    target.job=Promise.resolve().then(async()=>{
      try{
        const inline=target.current.filter(isArchive);
        let legacy=inline;
        const latest=merge(target.current,[]).find(r=>version(r.title));
        const nums=latest?version(latest.title):[];
        const oldCombined=inline.length&&nums[0]===0&&(nums[1]<3||nums[1]===3&&nums[2]<16);
        if(!oldCombined){
          const r=await SQOLSource.textAtRef(project,'CHANGELOG-LEGACY.md',target.ref,'/data/fallback/'+project+'/CHANGELOG-LEGACY.md');
          legacy=merge(parse(r.text),inline);
          if(!legacy.length)throw Error('No archive entries');
          target.legacySource=r.source;
        }else target.legacySource='combined';
        target.archive=legacy;target.legacyLoaded=true;target.archiveError=false;
      }catch(_){target.archiveError=true;}
      finally{target.job=null;if(data===target)render();}
    });
    updateStatus();return target.job;
  }
  async function select(project){
    const token=++generation;active=project;data=modeData(project);clearTimeout(timer);
    const target=data;
    modes.forEach(b=>{const on=b.dataset.changelogMode===project;b.classList.toggle('active',on);b.setAttribute('aria-pressed',String(on));});
    host.textContent='Loading release history…';state.textContent='Loading '+project+' changelog…';count.textContent='';archiveButton.disabled=true;
    try{
      if(!target.loaded){
        const ref=project==='stable'?(await SQOLSource.stableLatest()).tagName:'main';
        const r=await SQOLSource.textAtRef(project,'CHANGELOG.md',ref,'/data/fallback/'+project+'/CHANGELOG.md');
        if(token!==generation)return;
        target.ref=ref;target.current=parse(r.text);target.currentSource=r.source;
        if(!target.current.length)throw Error('No release headings');
        target.loaded=true;
      }
      if(token!==generation)return;
      render({initial:true});
      if(q()||location.hash)await loadArchive();
      if(token!==generation)return;
      const hash=location.hash.slice(1);
      if(hash){
        const normalized=hash.startsWith('release-')?hash:'release-'+hash.replace(/^v-?/,'').replace(/\./g,'-');
        const el=document.getElementById(normalized);
        if(el){el.open=true;el.scrollIntoView({block:'start'});}
      }
    }catch(_){if(token!==generation)return;host.textContent='Could not load release history. Use the GitHub releases link above.';state.textContent='Release notes unavailable';}
  }
  search.addEventListener('input',()=>{clearTimeout(timer);render();if(q())timer=setTimeout(()=>loadArchive(),180);});
  archiveButton.addEventListener('click',()=>loadArchive());
  expand.addEventListener('click',async()=>{const token=generation;await loadArchive();if(token===generation)render({openAll:true});});
  collapse.addEventListener('click',()=>host.querySelectorAll('details').forEach(el=>el.open=false));
  modes.forEach(b=>b.addEventListener('click',()=>select(b.dataset.changelogMode)));
  return select('stable');
}};

})();
