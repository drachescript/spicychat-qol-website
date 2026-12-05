/* Refresh the last known public sources without treating moved notes as deleted. */
const fs=require('node:fs');
const path=require('node:path');
const {parse,version,isArchive,key}=require('../assets/js/changelog.js');
const [root,stable,dev,tag]=process.argv.slice(2);
if(!root||!stable||!dev||!/^v\d+\.\d+\.\d+$/.test(tag))throw Error('Expected site, stable checkout, dev checkout and stable release tag');
const read=p=>fs.readFileSync(p,'utf8');
const json=p=>JSON.parse(read(p));
const write=(p,data)=>{fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,data);};
const put=(p,data)=>write(p,JSON.stringify(data,null,2)+'\n');
const manifest=json(path.join(stable,'manifest.json'));
if(manifest.version!==tag.slice(1))throw Error('Published tag and stable manifest disagree');
const fallback=path.join(root,'data/fallback');
const channels=[];
for(const [name,source] of [['stable',stable],['dev',dev]]){
  const main=read(path.join(source,'CHANGELOG.md'));
  const mainRows=parse(main);
  if(!mainRows.length)throw Error(name+': missing release headings');
  const legacyPath=path.join(source,'CHANGELOG-LEGACY.md');
  let legacy;
  if(fs.existsSync(legacyPath)){
    legacy=read(legacyPath);
    if(!parse(legacy).length)throw Error(name+': empty legacy file');
  }else{
    const archived=mainRows.filter(isArchive);
    if(!archived.length)throw Error(name+': legacy file missing and no inline historical entries; keep previous snapshots');
    legacy='# Archived history (from the combined upstream changelog)\n\n'+archived.map(r=>'## '+r.title+'\n'+r.lines.join('\n')+r.categories.map(c=>'\n### '+c.title+'\n'+c.lines.join('\n')).join('')).join('\n\n')+'\n';
  }
  const all=[...mainRows,...parse(legacy)];
  const keys=new Set(all.filter(r=>version(r.title)).map(key));
  if(name==='stable'&&!all.some(r=>version(r.title)?.join('.')===tag.slice(1)))throw Error('Stable changelog does not contain the published tag');
  const previous=['CHANGELOG.md','CHANGELOG-LEGACY.md'].flatMap(file=>{
    const p=path.join(fallback,name,file);return fs.existsSync(p)?parse(read(p)):[];
  });
  const missing=previous.filter(r=>version(r.title)&&!keys.has(key(r)));
  if(missing.length)throw Error(name+': historical release sections missing: '+missing.map(r=>r.title).join(', '));
  channels.push({name,main,legacy,features:read(path.join(source,'features.md')),readme:read(path.join(source,'README.md'))});
}
for(const {name,main,legacy,features,readme} of channels){
  const files={'CHANGELOG.md':main,'CHANGELOG-LEGACY.md':legacy,'features.md':features,'README.md':readme};
  for(const [file,contents] of Object.entries(files)){
    write(path.join(fallback,name,file),contents);
    if(name==='stable')write(path.join(fallback,file),contents);
  }
}
const configPath=path.join(root,'data/site-config.json'),config=json(configPath);
const versionName=tag.slice(1);
const releaseUrl='https://github.com/drachescript/spicychat-qol-extension/releases/tag/'+tag;
config.stableVersion=versionName;
config.stableReleaseUrl=releaseUrl;
config.stableRepoRaw='https://raw.githubusercontent.com/drachescript/spicychat-qol-extension/'+tag;
put(configPath,config);
const manifestPath=path.join(root,'extension/manifest.json'),webManifest=json(manifestPath);
if(webManifest.stable.tagName!==tag)delete webManifest.stable.publishedAt;
Object.assign(webManifest.stable,{version:versionName,tagName:tag,releaseUrl});
put(manifestPath,webManifest);
const fallbackManifestPath=path.join(fallback,'manifest.json'),fallbackManifest=json(fallbackManifestPath);
Object.assign(fallbackManifest,{version:versionName,version_name:versionName,description:'Bundled website fallback manifest for the public '+tag+' release.'});
put(fallbackManifestPath,fallbackManifest);
console.log('Synchronized published '+tag+' and Development documentation, including archived history.');
