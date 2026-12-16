#!/usr/bin/env node
"use strict";
// Feature selection smoke test. Validates script omission and profiles against
// the same pinned Custom source used by the actual website package builder.
// A browser install test is still necessary for actual SpicyChat behavior.
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const assert=require("node:assert/strict");
const {webcrypto}=require("node:crypto");
const root=path.resolve(__dirname,"..");
const code=fs.readFileSync(path.join(root,"assets/js/lite-features.js"),"utf8");
const release=fs.readFileSync(path.join(root,"lite/early-access/experimental-release.json"),"utf8");
const data=JSON.parse(release);
const test={};
const state=new Map();
// Local DOM simulation for selector interaction, not a browser installation.
class ElementFixture{
  constructor(tag){this.tagName=tag;this.children=[];this.events={};this.dataset={};this.hidden=false;this.value="";this.classList={toggle:()=>{}};this._text="";}
  append(...args){this.children.push(...args)} appendChild(x){this.append(x);return x}
  replaceChildren(...args){this.children=[...args];this._text=""}
  remove(){} addEventListener(type,fn){this.events[type]=fn} setAttribute(){} scrollIntoView(){}
  querySelector(q){return this.children.find(c=>c.tagName===q)||null}
  set textContent(s){this._text=String(s);this.children=[]}
  get textContent(){return this._text+this.children.map(c=>c.textContent||"").join(" ")}
  get nodes(){return [this,...this.children.flatMap(c=>c.nodes||[])]}
  fire(type,extra={}){return this.events[type]?.({target:this,preventDefault(){},stopPropagation(){},...extra})}
}
const selectors=new Map();
const documentFixture={querySelector:q=>{if(!selectors.has(q))selectors.set(q,new ElementFixture(q));return selectors.get(q)},createElement:t=>new ElementFixture(t),body:new ElementFixture("body")};
const pick=k=>selectors.get("[data-features-"+k+"]");
const button=(p,txt)=>p.nodes.find(n=>n.tagName==="button"&&n.textContent===txt);
const context={
  window:{__DSQ_CUSTOM_FEATURE_TEST__:test},
  document:documentFixture,
  location:{hash:"",origin:"https://spicychatqol.drache.uk",pathname:"/lite/",search:""},
  history:{replaceState(){}},
  localStorage:{getItem:k=>state.get(k)||null,setItem:(k,v)=>state.set(k,v),removeItem:k=>state.delete(k)},
  TextEncoder,TextDecoder,URL,URLSearchParams,Uint8Array,DataView,Blob,
  atob,btoa,crypto:webcrypto,console,Promise,setTimeout,clearTimeout,
  fetch:async (url,options)=>String(url)==="/lite/early-access/experimental-release.json"
    ?new Response(release,{status:200,headers:{"content-type":"application/json"}})
    :fetch(url, String(url).startsWith("https://api.github.com/")&&process.env.GITHUB_TOKEN
      ? {...options,headers:{...(options?.headers||{}),Authorization:"Bearer "+process.env.GITHUB_TOKEN}}
      :options)
};
vm.runInNewContext(code,context,{filename:"lite-features.js",timeout:10000});

(async()=>{
  await test.ready;
  assert.equal(test.selected().length,0);
  assert.equal(pick('list').children.length,test.count());
  assert(test.count()>=141,"Expected v0.3.29 individually named feature contracts");
  assert(test.sections().includes("Blocking"));
  assert(test.sections().includes("Filtering"));
  test.choose(["bot-blocking"]);
  let p=test.plan(),m=test.manifest();
  assert(p.activeFiles.has("content/bot-blocking.js"));
  assert(!p.activeFiles.has("content/language-filter.js"));
  assert(p.chosen.has("content/bot-blocking.js"));
  assert(!p.chosen.has("content/language-filter.js"));
  assert(!m.content_scripts.some(cs=>(cs.js||[]).includes("content/language-filter.js")));
  assert(test.backgroundProfile().includes('"bot-blocking"'));
  assert(!test.backgroundProfile().includes('"language-filter"'));
  assert(test.contentProfile().includes('"bot-blocking"'));
  assert(!test.contentProfile().includes('"language-filter"'));
  console.log("PASS: Bot Blocking does not select Language Filter");

  test.choose(["language-filter"]);
  p=test.plan();m=test.manifest();
  assert(p.activeFiles.has("content/language-filter.js"));
  assert(!p.activeFiles.has("content/bot-blocking.js"));
  assert(!p.chosen.has("content/bot-blocking.js"));
  assert(!m.content_scripts.some(cs=>(cs.js||[]).includes("content/bot-blocking.js")));
  assert(test.backgroundProfile().includes('"language-filter"'));
  assert(p.chosen.has("content/lorebook-public-qol.js"),"Language Filter must ship public Lorebook handler");
  assert(p.chosen.has("content/rulebook-public-qol.js"),"Language Filter must ship public Rulebook handler");
  assert(!p.chosen.has("settings/feature-panels/rulebook-public-qol.js"),"Language Filter must not enable Rulebook blocking Settings");
  assert(m.content_scripts.some(cs=>(cs.js||[]).includes("content/lorebook-public-qol.js")));
  assert(m.content_scripts.some(cs=>(cs.js||[]).includes("content/rulebook-public-qol.js")));
  console.log("PASS: Language Filter includes public listing helpers without enabling blocking controls");

  test.choose(["auto-blocking"]);
  p=test.plan();m=test.manifest();
  assert(p.activeFiles.has("content/auto-blocking.js"));
  assert(p.activeFiles.has("content/bot-blocking.js"));
  assert(p.activeFiles.has("content/cards.js"));
  assert(!p.activeFiles.has("content/language-filter.js"));
  assert(test.recipe().selectedFeatures.includes("bot-blocking"));
  assert(test.recipe().selectedFeatures.includes("cards"));
  console.log("PASS: Auto Blocking pulls its bot/card dependencies, not Language Filter");

  test.choose(["auto-images"]);
  p=test.plan();
  assert(p.activeFiles.has("content/auto-images.js"));
  assert(p.activeFiles.has("content/chat-picture-core.js"));
  assert(p.activeFiles.has("content/custom-pictures-menu.js"));
  assert(!p.activeFiles.has("content/auto-voice.js"));
  assert(!p.chosen.has("content/auto-voice.js"));
  console.log("PASS: Auto Images includes picture helpers but omits Auto Voice");

  test.choose(["character-pictures"]);
  p=test.plan();
  assert(p.activeFiles.has("content/character-pictures.js"));
  assert(p.activeFiles.has("content/chat-picture-editor-core.js"));
  assert(p.activeFiles.has("content/chat-picture-override-core.js"));
  assert(!p.activeFiles.has("content/persona-pictures.js"));
  assert(!p.activeFiles.has("content/picture-library.js"));
  console.log("PASS: Character Pictures includes required editor helpers separately from Persona Pictures");

  test.choose(["chat-search"]);
  p=test.plan();
  assert(p.selectedStyles.has("content/styles/chat-search.css"));
  test.choose([]);
  p=test.plan();
  assert(!p.selectedStyles.has("content/styles/chat-search.css"));
  console.log("PASS: feature-owned Chat Search CSS is omitted when not selected");

  test.choose(["model-quick-access"]);
  p=test.plan();
  assert(p.activeFiles.has("content/model-quick-access.js"));
  assert(p.activeFiles.has("content/model-selector.js"));
  assert(p.selectedStyles.has("content/styles/model-quick-access.css"));
  assert(test.recipe().selectedFeatures.includes("model-selector"));
  assert(!p.activeFiles.has("content/chat-lorebook-manager.js"));
  console.log("PASS: Model Quick Access pulls its Model Selector dependency and dedicated CSS");

  test.choose(["previously-chatted-indicator"]);
  p=test.plan();
  assert(p.activeFiles.has("content/previously-chatted-indicator.js"));
  assert(p.activeFiles.has("content/opened-chats.js"));
  assert(p.selectedStyles.has("content/styles/previously-chatted-indicator.css"));
  assert(!p.activeFiles.has("content/model-quick-access.js"));
  console.log("PASS: Previously Chatted Indicator pulls Opened Chats, not Model Quick Access");

  test.choose([]);
  p=test.plan();m=test.manifest();
  assert(!p.chosen.has("content/chat-continuation.js"));
  assert(!p.chosen.has("content/favorites-recovery.js"));
  assert(!p.chosen.has("settings/feature-panels/chat-continuation.js"));
  assert(!p.selectedStyles.has("content/styles/chat-continuation.css"));
  assert(!m.content_scripts.some(cs=>(cs.js||[]).includes("content/chat-continuation.js")));
  test.choose(["chat-continuation"]);
  p=test.plan();m=test.manifest();
  assert(p.chosen.has("content/chat-continuation.js"));
  assert(p.chosen.has("content/card-token-info.js"));
  assert(p.chosen.has("settings/feature-panels/chat-continuation.js"));
  assert(p.selectedStyles.has("content/styles/chat-continuation.css"));
  assert(m.web_accessible_resources?.some(row=>(row.resources||[]).includes("content/chat-continuation.js")), "Selected Chat Continuation must be importable on demand");
  assert(!p.chosen.has("content/favorites-recovery.js"));
  test.choose(["later-bots"]);
  p=test.plan();m=test.manifest();
  assert(p.chosen.has("content/later-bots.js"));
  assert(!p.chosen.has("content/favorites-recovery.js"));
  assert(!p.chosen.has("content/favorite-bots.js"));
  assert(m.content_scripts.some(cs=>(cs.js||[]).includes("content/later-bots.js")));
  test.choose(["favorite-bots"]);
  p=test.plan();m=test.manifest();
  assert(p.chosen.has("content/favorite-bots.js"));
  assert(p.chosen.has("content/later-bots.js"),"Favorites now requires Later");
  assert(!p.chosen.has("content/favorites-recovery.js"));
  test.choose([]);
  p=test.plan();m=test.manifest();
  for(const filename of ["content/later-bots.js","content/favorite-bots.js","content/favorites-recovery.js"])
    assert(!p.chosen.has(filename),"Unselected Favorites or Later script included: "+filename);
  console.log("PASS: v0.2.86 Later, native Favorites and Recovery remain separately selectable");

  test.choose(["favorites-recovery"]);
  p=test.plan();m=test.manifest();
  assert(p.chosen.has("content/favorites-recovery.js"));
  assert(p.chosen.has("content/favorite-bots.js"));
  assert(p.chosen.has("content/later-bots.js"));
  assert(test.recipe().selectedFeatures.includes("favorite-bots"));
  assert(test.recipe().selectedFeatures.includes("later-bots"));
  assert(!p.chosen.has("content/chat-continuation.js"));
  assert(!p.selectedStyles.has("content/styles/chat-continuation.css"));
  assert(m.web_accessible_resources?.some(row=>(row.resources||[]).includes("content/favorites-recovery.js")), "Selected Favorites Recovery must be importable on demand");
  console.log("PASS: v0.2.86 Continuation and Favorites Recovery package independently");

  test.choose([]);
  p=test.plan();m=test.manifest();
  assert(!p.chosen.has("content/text-replacements.js"));
  test.choose(["text-replacements"]);
  p=test.plan();m=test.manifest();
  assert(p.chosen.has("content/text-replacements.js"));
  assert(!m.content_scripts.some(cs => (cs.js || []).includes("content/text-replacements.js")), "Text Replacements should load on demand");
  assert(m.web_accessible_resources?.some(row => (row.resources || []).includes("content/text-replacements.js")), "Selected Text Replacements module must remain importable");
  test.choose(["chat-search"]);
  p=test.plan();m=test.manifest();
  assert(!p.chosen.has("content/text-replacements.js"));
  assert(!m.content_scripts.some(cs => (cs.js || []).includes("content/text-replacements.js")));
  console.log("PASS: v0.2.86 Text Replacements / Word Censor runtime packages only when selected");

  test.choose([]);
  p=test.plan();m=test.manifest();
  assert(!p.chosen.has("content/daily-message-limit.js"));
  assert(!p.chosen.has("settings/feature-panels/daily-message-limit.js"));
  assert(!m.content_scripts.some(cs=>(cs.js||[]).includes("content/daily-message-limit.js")));
  test.choose(["daily-message-limit"]);
  p=test.plan();m=test.manifest();
  assert(p.chosen.has("content/daily-message-limit.js"));
  assert(p.chosen.has("settings/feature-panels/daily-message-limit.js"));
  assert(m.content_scripts.some(cs=>(cs.js||[]).includes("content/daily-message-limit.js")));
  test.choose(["chat-search"]);
  p=test.plan();m=test.manifest();
  assert(!p.chosen.has("content/daily-message-limit.js"));
  assert(!p.chosen.has("settings/feature-panels/daily-message-limit.js"));
  assert(!m.content_scripts.some(cs=>(cs.js||[]).includes("content/daily-message-limit.js")));
  console.log("PASS: v0.2.86 daily message limit packages only when selected");

  test.choose([]);
  p=test.plan();m=test.manifest();
  assert(!p.chosen.has("content/memory-packs.js"));
  assert(!p.chosen.has("content/lorebook-moderation-review.js"));
  test.choose(["memory-manager"]);
  p=test.plan();m=test.manifest();
  assert(p.chosen.has("content/memory-manager.js"));
  assert(p.chosen.has("content/memory-packs.js"));
  assert(m.web_accessible_resources?.some(row=>(row.resources||[]).includes("content/memory-packs.js")), "Selected Memory Packs must remain available for on-demand import");
  assert(!p.chosen.has("content/lorebook-moderation-review.js"));
  test.choose(["moderation-warnings"]);
  p=test.plan();m=test.manifest();
  assert(p.chosen.has("content/moderation-warnings.js"));
  assert(p.chosen.has("content/lorebook-moderation-review.js"));
  assert(m.web_accessible_resources?.some(row=>(row.resources||[]).includes("content/lorebook-moderation-review.js")), "Selected Lorebook Review must remain available for on-demand import");
  assert(!p.chosen.has("content/memory-packs.js"));
  test.choose(["chat-search"]);
  p=test.plan();
  assert(!p.chosen.has("content/memory-packs.js"));
  assert(!p.chosen.has("content/lorebook-moderation-review.js"));
  console.log("PASS: v0.2.86 Memory Packs and Lorebook Review follow their parent features");

  test.choose(["chat-bookmarks"]);
  p=test.plan();m=test.manifest();
  assert(p.chosen.has("content/chat-bookmarks.js"));
  assert(p.chosen.has("content/chat-history-navigator.js"));
  assert(p.chosen.has("settings/feature-panels/chat-bookmarks.js"));
  assert(!m.content_scripts.some(cs => (cs.js || []).includes("content/chat-history-navigator.js")), "History Navigator must remain on-demand");
  assert(m.web_accessible_resources?.some(row => (row.resources || []).includes("content/chat-history-navigator.js")), "Selected History Navigator must remain importable");
  test.choose(["chat-search"]);
  p=test.plan();m=test.manifest();
  assert(!p.chosen.has("content/chat-bookmarks.js"));
  assert(!p.chosen.has("content/chat-history-navigator.js"));
  assert(!m.content_scripts.some(cs => (cs.js || []).includes("content/chat-history-navigator.js")));
  console.log("PASS: v0.2.86 History Navigator follows Chat Bookmarks selection");

  test.choose(["chat-lorebook-manager"]);
  p=test.plan();
  assert(p.activeFiles.has("content/chat-lorebook-manager.js"));
  assert(p.selectedStyles.has("content/styles/chat-lorebook-manager.css"));
  assert(p.chosen.has("background/features/background-chat-lorebook-local.js"));
  assert(!p.activeFiles.has("content/model-quick-access.js"));
  console.log("PASS: Chat Lorebook Manager has an independent script and stylesheet");

  test.choose(["story-day-tracker"]);
  p=test.plan();m=test.manifest();
  assert(p.selectedStyles.has("content/styles/story-day-tracker.css"));
  assert(m.content_scripts.some(cs=>(cs.css||[]).includes("content/styles/story-day-tracker.css")));
  test.choose([]);
  p=test.plan();
  assert(!p.selectedStyles.has("content/styles/story-day-tracker.css"));
  console.log("PASS: Story Day Tracker owns its v0.2.54 style separately");

  test.choose(["wiki-lorebook-importer"]);
  p=test.plan();
  assert(p.selectedStyles.has("content/styles/wiki-lorebook-importer.css"));
  test.choose([]);
  p=test.plan();
  assert(!p.selectedStyles.has("content/styles/wiki-lorebook-importer.css"));
  console.log("PASS: Wiki Lorebook Importer stylesheet omitted when unselected");

  test.choose(["ooc"]);
  p=test.plan();
  assert(p.selectedStyles.has("content/styles/ooc.css"));
  test.choose([]);
  p=test.plan();
  assert(!p.selectedStyles.has("content/styles/ooc.css"));
  console.log("PASS: v0.2.54 OOC styles no longer required in unrelated builds");

  test.choose(["soundscapes"]);
  p=test.plan();
  assert(p.selectedStyles.has("content/styles/soundscapes.css"));
  test.choose([]);
  p=test.plan();
  assert(!p.selectedStyles.has("content/styles/soundscapes.css"));
  console.log("PASS: Soundscapes styles can be omitted independently in v0.2.55");

  test.choose(["my-creations-backup"]);
  p=test.plan();
  assert(p.chosen.has("content/my-creations-backup.js"));
  for(const dep of ["bot-backup","card-token-info","lorebook-backup","lorebook-tags"])
    assert(test.recipe().selectedFeatures.includes(dep),"My Creations Backup dependency missing: "+dep);
  assert(p.chosen.has("settings/feature-panels/bot-backup.js"));
  assert(p.chosen.has("settings/feature-panels/lorebook-backup.js"));
  console.log("PASS: v0.2.56 My Creations Backup pulls Bot/Lorebook Backup and owned Settings");

  test.choose(["bot-archive"]);
  p=test.plan();
  assert(p.chosen.has("settings/feature-panels/bot-archive.js"));
  console.log("PASS: Bot Archive v0.2.56 dedicated Settings panel included on selection");

  test.choose([]);
  p=test.plan();m=test.manifest();
  for (const optional of [
    "content/chat-smart-folders.js","content/chat-width-controls.js","content/native-memory-probe.js",
    "content/chat-history-navigator.js",
    "content/chat-lorebook-recall.js","content/chat-lorebook-suggestions.js",
    "settings/feature-panels/native-memory-probe.js",
    "content/private-lorebook-bridge.js","content/private-lorebook-storage.js",
    "content/private-lorebook-auth.js","content/private-lorebook-recovery.js",
    "content/private-lorebook-archive-handoff.js","content/private-lorebook-archive-setup.js",
    "content/private-lorebook-archive-upload-main.js"]) {
    assert(!p.chosen.has(optional),"Unselected new optional script in build: "+optional);
  }
  assert(!p.selectedStyles.has("content/styles/private-lorebook-bridge.css"));
  assert(!p.selectedStyles.has("content/styles/chat-smart-folders.css"));
  console.log("PASS: v0.2.86 optional Lorebook/Memory/Smart Folder files omitted by default");

  test.choose(["chat-smart-folders"]);
  p=test.plan();
  assert(test.recipe().selectedFeatures.includes("chat-organizer"));
  assert(p.chosen.has("content/chat-smart-folders.js"));
  assert(p.chosen.has("settings/feature-panels/chat-smart-folders.js"));
  assert(p.selectedStyles.has("content/styles/chat-smart-folders.css"));
  assert(!p.chosen.has("content/private-lorebook-bridge.js"));
  console.log("PASS: Smart Chat Folders independent of private Lorebook bridge");

  test.choose(["private-lorebook-bridge"]);
  p=test.plan();
  for(const f of ["context-keeper","chat-lorebook-manager"])
    assert(test.recipe().selectedFeatures.includes(f),"Bridge dependency missing: "+f);
  for(const f of ["content/private-lorebook-bridge.js","content/private-lorebook-storage.js",
    "content/private-lorebook-recovery.js","content/private-lorebook-auth.js",
    "content/private-lorebook-archive-setup.js","content/private-lorebook-archive-upload-main.js",
    "settings/feature-panels/private-lorebook-bridge.js"])
    assert(p.chosen.has(f),"Selected Bridge helper missing: "+f);
  assert(p.selectedStyles.has("content/styles/private-lorebook-bridge.css"));
  assert(!p.chosen.has("content/chat-smart-folders.js"));
  console.log("PASS: Private Lorebook bridge includes reviewed Archive helpers without Smart Folders");

  test.choose(["chat-lorebook-recall"]);
  p=test.plan();
  assert(p.chosen.has("settings/feature-panels/chat-lorebook-recall.js"));
  assert(!p.chosen.has("content/private-lorebook-bridge.js"));
  test.choose(["native-memory-probe"]);
  p=test.plan();
  assert(test.recipe().selectedFeatures.includes("generation-metadata"));
  assert(p.chosen.has("content/native-memory-probe.js"));
  assert(p.chosen.has("settings/feature-panels/native-memory-probe.js"));
  assert(p.chosen.has("background/features/background-native-memory-probe.js"));
  assert(!p.chosen.has("background/features/background-context-keeper-storage.js"));
  assert(!p.chosen.has("background/features/background-chat-lorebook-local.js"));
  assert(!p.chosen.has("content/chat-lorebook-recall.js"));
  console.log("PASS: Local recall and native Memory probe can be selected separately");

  test.choose(["ooc","chat-index"]);
  p=test.plan();
  assert(p.chosen.has("content/ooc.js"));
  assert(p.chosen.has("content/ooc-composer.js"));
  assert(p.chosen.has("content/chat-index.js"));
  assert(!p.chosen.has("content/language-filter.js"));
  assert(p.selectedStyles.has("content/styles/ooc.css"));
  assert.equal(test.recipe().selectedFeatures.length,2);
  console.log("PASS: OOC + Chat Index includes only requested feature scripts and shared files");

  test.choose([]);
  p=test.plan();
  assert(!p.chosen.has("content/ooc.js"));
  assert(!p.chosen.has("content/chat-index.js"));
  assert(p.chosen.has("content/main.js"));
  for(const file of ["background/features/background-context-keeper-storage.js",
    "background/features/background-chat-lorebook-local.js",
    "background/features/background-native-memory-probe.js"])
    assert(!p.chosen.has(file),"Unselected v0.2.86 background handler included: "+file);
  console.log("PASS: all optional features OFF leaves shared Core scripts");

  test.choose(["bot-blocking","language-filter"]);
  const fileCount=p.chosen.size;
  const features=test.recipe().selectedFeatures;
  assert.deepEqual([...features],["bot-blocking","language-filter"]);
  console.log("PASS: saved individual-feature recipe =",features.join(", "));

  // Test package transformations on real, pinned Full-source HTML/worker files.
  const base="https://raw.githubusercontent.com/"+data.repository+"/"+data.commit+"/";
  const [optionsRes,entryRes]=await Promise.all([fetch(base+"options.html"),fetch(base+"background-entry.js")]);
  assert(optionsRes.ok&&entryRes.ok,"Pinned source HTML/worker should be downloadable");
  const originalOptions=await optionsRes.text(),originalWorker=await entryRes.text();
  const index=test.getPackageIndex();
  const ownedSettings=[...new Set(index.features.flatMap(x=>x.settings))];
  assert(ownedSettings.length>=76,"Expected 76 v0.2.86 Settings panel ownership records");
  assert(index.features.every(f=>!f.defaultSelected&&!f.defaultUpdatesEnabled));
  test.choose([]);
  p=test.plan();
  for(const file of ownedSettings)assert(!p.chosen.has(file),"Unselected Settings script physically retained: "+file);
  for(const file of ["background/background-translation.js","background/background-wiki-fetch.js"])
    assert(!p.chosen.has(file),"Unselected message-only background service retained: "+file);
  const emptySettings=test.pruneSettings(originalOptions);
  const emptyWorker=test.pruneBackground(originalWorker);
  assert(!emptySettings.includes('id="reportLinkCollectorSettingsCard"'),"Unselected Report Link Collector Settings should be omitted");
  for(const file of ownedSettings)assert(!emptySettings.includes('src="'+file+'"'),"Settings HTML still imports "+file);
  assert(!emptySettings.includes('data-dsq-feature-panel="translation"'));
  assert(!emptySettings.includes('data-dsq-feature-panel="context-keeper"'));
  assert(!emptyWorker.includes('"background/background-translation.js"'));
  assert(!emptyWorker.includes('"background/background-wiki-fetch.js"'));
  assert(!emptyWorker.includes('"background/features/background-blocking-presets.js"'), "Unselected Archive Blocking Presets background handler retained");
  assert(!emptyWorker.includes('"background/features/background-lorebook-import.js"'), "Unselected Lorebook import background handler retained");
  for(const file of ["background/features/background-context-keeper-storage.js",
    "background/features/background-chat-lorebook-local.js",
    "background/features/background-native-memory-probe.js"])
    assert(!emptyWorker.includes(JSON.stringify(file)),"Unselected background import remained: "+file);
  assert(emptyWorker.includes('"background/background-events.js"'));
  console.log("PASS: all 76 owned Settings panels and two safe optional background services are omitted when OFF");

  test.choose(["translation","context-keeper"]);
  p=test.plan();
  assert(p.chosen.has("settings/feature-panels/translation.js"));
  assert(p.chosen.has("settings/feature-panels/context-keeper.js"));
  assert(p.chosen.has("background/features/background-context-keeper-storage.js"));
  assert(!p.chosen.has("settings/feature-panels/soundscapes.js"));
  assert(p.chosen.has("background/background-translation.js"));
  assert(!p.chosen.has("background/background-wiki-fetch.js"));
  const selectedSettings=test.pruneSettings(originalOptions);
  assert(selectedSettings.includes('src="settings/feature-panels/translation.js"'));
  assert(selectedSettings.includes('src="settings/feature-panels/context-keeper.js"'));
  assert(!selectedSettings.includes('src="settings/feature-panels/soundscapes.js"'));
  assert(selectedSettings.includes('data-dsq-feature-panel="translation"'));
  assert(!selectedSettings.includes('data-dsq-feature-panel="soundscapes"'));
  const selectedWorker=test.pruneBackground(originalWorker);
  assert(selectedWorker.includes('"background/background-translation.js"'));
  assert(selectedWorker.includes('"background/features/background-context-keeper-storage.js"'));
  assert(!selectedWorker.includes('"background/features/background-chat-lorebook-local.js"'));
  assert(!selectedWorker.includes('"background/background-wiki-fetch.js"'));
  const missingTranslation=originalOptions.replace(/<script\b[^>]*\bsrc="settings\/feature-panels\/translation\.js"[^>]*><\/script>/i,'');
  assert(missingTranslation!==originalOptions,"Missing Translation script declaration in source fixture");
  assert.throws(()=>test.pruneSettings(missingTranslation),
    /Cannot safely isolate Settings panel/,"A missing known panel must fail closed");
  console.log("PASS: selected Settings panels and Translation background remain, unselected ones are removed");

  test.choose(["lorebook-backup"]);
  p=test.plan();
  assert(p.chosen.has("background/features/background-lorebook-import.js"),"Selected Lorebook Backup requires its import handler");
  assert(test.pruneBackground(originalWorker).includes('"background/features/background-lorebook-import.js"'),"Selected Lorebook import handler removed");
  test.choose([]);
  assert(!test.plan().chosen.has("background/features/background-lorebook-import.js"));
  assert(!test.pruneBackground(originalWorker).includes('"background/features/background-lorebook-import.js"'));
  console.log("PASS: v0.3.0 Lorebook import background handler is opt-in");

  // v0.3.2 Creator Tools requires the shared gate, but its Inspector factory is optional.
  test.choose([]);
  p=test.plan();
  const sctFactory="background/features/background-sct-inspector.js";
  const sctGate="background/sct-inspector-gate.js";
  assert(p.chosen.has(sctGate),"Shared SCT routing gate is required even in a minimal build");
  assert(!p.chosen.has(sctFactory),"Unselected SCT factory must not be packaged");
  assert(!p.chosen.has("content/creator-tools-integration.js"));
  assert(!p.chosen.has("settings/feature-panels/creator-tools-integration.js"));
  const noSct=test.pruneBackground(originalWorker);
  assert(noSct.includes('importScripts("'+sctGate+'");'));
  assert(!noSct.includes(sctFactory));
  test.choose(["creator-tools-integration"]);
  p=test.plan();m=test.manifest();
  assert(p.chosen.has(sctGate)&&p.chosen.has(sctFactory));
  for(const dep of ["bot-backup","lorebook-backup","lorebook-tags"])
    assert(test.recipe().selectedFeatures.includes(dep),"Creator Tools dependency missing: "+dep);
  assert(p.chosen.has("content/creator-tools-integration.js"));
  assert(p.chosen.has("settings/feature-panels/creator-tools-integration.js"));
  assert(m.web_accessible_resources.some(row=>(row.resources||[]).includes("content/creator-tools-integration.js")));
  const withSct=test.pruneBackground(originalWorker);
  assert(withSct.includes('if (dsqBackgroundHasFeature("creator-tools-integration")) importScripts("'+sctFactory+'");'));
  assert(withSct.indexOf(sctGate)<withSct.indexOf(sctFactory));
  test.choose([]);
  assert(!test.plan().chosen.has("content/sidebar-redesign.js"));
  test.choose(["sidebar"]);
  p=test.plan();m=test.manifest();
  assert(p.chosen.has("content/sidebar.js")&&p.chosen.has("content/sidebar-redesign.js"));
  assert(p.chosen.has("settings/feature-panels/sidebar.js"));
  assert(m.web_accessible_resources.some(row=>(row.resources||[]).includes("content/sidebar-redesign.js")));
  console.log("PASS: v0.3.2 sidebar helper and Creator Tools dependencies are selectable; SCT routing gate stays shared");

  test.choose(["report-link-collector"]);
  p=test.plan();m=test.manifest();
  assert(test.recipe().selectedFeatures.includes("cards"),"Report Link Collector depends on Cards");
  assert(p.chosen.has("content/report-link-collector.js"),"Selected Report Link Collector module missing");
  assert(!m.content_scripts.some(cs=>(cs.js||[]).includes("content/report-link-collector.js")),"Collector must stay on demand");
  assert(m.web_accessible_resources?.some(row=>(row.resources||[]).includes("content/report-link-collector.js")),"Collector lazy module not accessible");
  assert(test.pruneSettings(originalOptions).includes('id="reportLinkCollectorSettingsCard"'),"Collector Settings card missing");
  test.choose([]);
  assert(!test.plan().chosen.has("content/report-link-collector.js"));
  console.log("PASS: v0.3.0 Report Link Collector remains independently optional");

  test.choose(["archive-blocking-presets"]);
  p=test.plan();
  assert(p.chosen.has("background/features/background-blocking-presets.js"));
  assert(p.chosen.has("settings/feature-panels/archive-blocking-presets.js"));
  const presetWorker=test.pruneBackground(originalWorker);
  const presetSettings=test.pruneSettings(originalOptions);
  assert(presetWorker.includes('"background/features/background-blocking-presets.js"'));
  assert(!presetWorker.includes('"background/features/background-community-themes.js"'));
  assert(presetSettings.includes('src="settings/feature-panels/archive-blocking-presets.js"'));
  test.choose([]);
  assert(!test.pruneBackground(originalWorker).includes('"background/features/background-blocking-presets.js"'));
  console.log("PASS: v0.3.0 Archive Blocking Presets background and Settings are independently optional");
  // Test source-level inclusion/omission after the v0.2.86 Settings split.
  for(const fid of ["personas","selection-memory","daily-message-limit","soundscapes","translation"]){
    const panel="settings/feature-panels/"+fid+".js";
    test.choose([fid]);
    const chosen=test.plan().chosen;
    assert(chosen.has(panel),"Selected Settings panel is missing: "+panel);
    const markup=test.pruneSettings(originalOptions);
    assert(markup.includes('src="'+panel+'"'),"Selected Settings script missing: "+panel);
    assert(markup.includes('data-dsq-feature-panel="'+fid+'"'),"Selected Settings placeholder missing: "+fid);
    if(fid==="soundscapes"){
      assert(chosen.has("settings/styles/soundscapes.css"),"Soundscapes Settings CSS missing");
    }else{
      assert(!chosen.has("settings/styles/soundscapes.css"),"Unrelated Settings CSS shipped");
    }
    for(const other of ["personas","selection-memory","daily-message-limit","soundscapes","translation"])
      if(other!==fid)assert(!chosen.has("settings/feature-panels/"+other+".js"),"Unselected panel included: "+other);
  }
  test.choose([]);
  const offPlan=test.plan();
  assert(!offPlan.chosen.has("settings/styles/soundscapes.css"));
  const offHtml=test.pruneSettings(originalOptions);
  for(const fid of ["personas","selection-memory","daily-message-limit","soundscapes","translation"]){
    assert(!offPlan.chosen.has("settings/feature-panels/"+fid+".js"),"Unselected panel included: "+fid);
    assert(!offHtml.includes('data-dsq-feature-panel="'+fid+'"'),"Unselected placeholder remains: "+fid);
  }
  const missingPersonas=originalOptions.replace(/<script\b[^>]*\bsrc="settings\/feature-panels\/personas\.js"[^>]*><\/script>/i,'');
  assert(missingPersonas!==originalOptions,"Missing Personas script declaration in source fixture");
  assert.throws(()=>test.pruneSettings(missingPersonas),
    /Cannot safely isolate Settings panel/);
  console.log("PASS: v0.2.86 Settings isolation for Personas, Selection Memory, daily limit, Soundscapes and Translation");

  test.choose(["wiki-lorebook-importer"]);
  const wikiWorker=test.pruneBackground(originalWorker);
  assert(wikiWorker.includes('"background/background-wiki-fetch.js"'));
  assert(!wikiWorker.includes('"background/background-translation.js"'));
  console.log("PASS: Wiki Fetch can be included without Translation background");


  // v0.2.86 pins and local Rulebook blocking are independent, opt-in features.
  test.choose([]);
  p=test.plan();m=test.manifest();
  for(const item of ["content/chat-pins.js","content/styles/chat-pins.css",
    "content/rulebook-public-qol.js","settings/feature-panels/chat-pins.js",
    "settings/feature-panels/rulebook-public-qol.js"])
    assert(!p.chosen.has(item),"Unexpected optional feature in empty Custom build: "+item);
  const emptyOptions=test.pruneSettings(originalOptions);
  assert(!emptyOptions.includes('data-dsq-feature-panel="chat-pins"'));
  assert(!emptyOptions.includes('data-dsq-feature-panel="rulebook-public-qol"'));

  test.choose(["chat-pins"]);p=test.plan();m=test.manifest();
  assert(test.recipe().selectedFeatures.includes("chat-list"),"Chat Pins requires Chat List");
  assert(p.chosen.has("content/chat-pins.js"));
  assert(p.chosen.has("content/chat-list.js"));
  assert(p.selectedStyles.has("content/styles/chat-pins.css"));
  assert(p.chosen.has("settings/feature-panels/chat-pins.js"));
  assert(!p.chosen.has("content/rulebook-public-qol.js"));
  assert(!p.chosen.has("settings/feature-panels/rulebook-public-qol.js"));
  assert(m.web_accessible_resources?.some(row=>(row.resources||[]).includes("content/chat-pins.js")), "Chat Pins must remain available for on-demand import");
  assert(m.content_scripts.some(cs=>(cs.css||[]).includes("content/styles/chat-pins.css")), "Selected Chat Pins CSS must remain in manifest");
  const pinOptions=test.pruneSettings(originalOptions);
  assert(pinOptions.includes('data-dsq-feature-panel="chat-pins"'));
  assert(!pinOptions.includes('data-dsq-feature-panel="rulebook-public-qol"'));

  test.choose(["rulebook-public-qol"]);p=test.plan();m=test.manifest();
  assert(p.chosen.has("content/rulebook-public-qol.js"));
  assert(p.chosen.has("settings/feature-panels/rulebook-public-qol.js"));
  assert(!p.chosen.has("content/chat-pins.js"));
  assert(!p.selectedStyles.has("content/styles/chat-pins.css"));
  assert(!p.chosen.has("settings/feature-panels/chat-pins.js"));
  assert(m.content_scripts.some(cs=>(cs.js||[]).includes("content/rulebook-public-qol.js")));
  const ruleOptions=test.pruneSettings(originalOptions);
  assert(ruleOptions.includes('data-dsq-feature-panel="rulebook-public-qol"'));
  assert(!ruleOptions.includes('data-dsq-feature-panel="chat-pins"'));
  test.choose(["chat-search"]);p=test.plan();
  assert(!p.chosen.has("content/chat-pins.js"));
  assert(!p.chosen.has("content/rulebook-public-qol.js"));
  console.log("PASS: v0.2.86 Chat Pins and Rulebook blocking package independently");


  // Newly added 0.2.70–0.2.73 controls belong to their existing top-level feature.
  const newKeys={
    "chat-list":["chatListTwoColumns","chatListPopoutShortcut","chatListRenameShortcut"],
    "chat-topbar":["chatAlwaysShowProfileLink","chatJumpToStartShortcut","chatOpenWindowShortcut","chatGenerationSettingsShortcut"],
    "message-options":["messageBottomMenuShortcut"],
    "chat-export":["chatExportIncludeImageLinks"],
    "exact-message-counts":["showNewBotBadge"],
    "my-creations-backup":["enableAccountMigrationAssistant"],
    "language-filter":["languageFilterLorebooks","languageFilterRulebooks"]
  };
  for(const [feature,keys] of Object.entries(newKeys)){
    const entry=test.getPackageIndex().features.find(f=>f.id===feature);
    assert(entry && entry.defaultSelected===false && entry.defaultUpdatesEnabled===false,
      "New feature group missing or unexpectedly on by default: "+feature);
  }
  test.choose(["chat-list"]);p=test.plan();
  assert(p.chosen.has("content/chat-list.js"));
  assert(!p.chosen.has("content/chat-pins.js"),"Chat List should not automatically enable Pins");
  test.choose(["chat-export"]);p=test.plan();
  assert(p.chosen.has("content/chat-export.js"));
  assert(!p.chosen.has("content/language-filter.js"));
  console.log("PASS: v0.2.86 new options stay grouped with their feature owners");


  // Full QoL Stage 5 Settings splits must remain removable in Custom packages.
  for(const fid of ["accessibility","chat-bubbles","chat-list","quick-panel",
                    "sidebar","text-replacements","language-filter"]){
    const panel="settings/feature-panels/"+fid+".js";
    test.choose([fid]);
    const plan=test.plan();
    assert(plan.chosen.has(panel),"Missing selected Settings module: "+fid);
    const markup=test.pruneSettings(originalOptions);
    assert(markup.includes('src="'+panel+'"'),"Selected Settings import missing: "+fid);
    assert(markup.includes('data-dsq-feature-panel="'+fid+'"'),"Selected Settings mount missing: "+fid);
  }
  for(const [fid,count] of [["android-app",2],["quick-panel",4],["top-bar",2]]){
    test.choose([fid]);
    let markup=test.pruneSettings(originalOptions);
    assert(markup.split('data-dsq-feature-panel="'+fid+'"').length-1===count,
      "Multiple Settings mounts lost for "+fid);
  }
  test.choose([]);
  const absent=test.plan();
  const stripped=test.pruneSettings(originalOptions);
  for(const fid of ["accessibility","chat-bubbles","chat-list","quick-panel",
                    "sidebar","text-replacements","language-filter",
                    "android-app","top-bar"]){
    assert(!absent.chosen.has("settings/feature-panels/"+fid+".js"),
      "Unselected Settings module included: "+fid);
    assert(!stripped.includes('data-dsq-feature-panel="'+fid+'"'),
      "Unselected Settings mount retained: "+fid);
  }
  assert(!stripped.includes('id="chatListTwoColumns"'),
    "Chat List shortcut controls must be feature-owned, not shared inline controls");
  console.log("PASS: v0.2.86 owned Settings modules and multi-mount pruning");


  // New optional v0.2.86 archive shortcuts remain opt-in in Custom packages.
  test.choose([]);
  assert(!test.plan().chosen.has("content/archive-website-link.js"),
    "Archive shortcut must not load unless selected");
  test.choose(["archive-website-link"]);
  const archivePlan=test.plan();
  assert(archivePlan.chosen.has("content/archive-website-link.js"),
    "Selected archive shortcut runtime missing");
  assert(archivePlan.chosen.has("settings/feature-panels/archive-website-link.js"),
    "Selected archive shortcut Settings missing");
  test.choose([]);
  console.log("PASS: v0.2.86 Archive shortcut is independently selectable");


  // v0.2.86: Research Export stays off until selected, including its worker
  // and read-only background memory helper.
  test.choose([]);
  let researchPlan=test.plan(), researchManifest=test.manifest();
  assert(!researchPlan.chosen.has("content/bulk-chat-research.js"));
  assert(!researchPlan.chosen.has("content/bulk-chat-research-worker.js"));
  assert(!researchPlan.chosen.has("background/features/background-research-memory-export.js"));
  assert(!test.pruneBackground(originalWorker).includes("background/features/background-research-memory-export.js"));
  assert(!test.pruneSettings(originalOptions).includes('data-dsq-feature-panel="bulk-chat-research"'));
  assert(!researchManifest.web_accessible_resources?.some(row=>(row.resources||[]).includes("content/bulk-chat-research-worker.js")));
  test.choose(["bulk-chat-research"]);
  researchPlan=test.plan(); researchManifest=test.manifest();
  for(const file of ["content/bulk-chat-research.js","content/bulk-chat-research-worker.js","background/features/background-research-memory-export.js","settings/feature-panels/bulk-chat-research.js"])
    assert(researchPlan.chosen.has(file), "Selected research asset missing: "+file);
  assert(test.pruneBackground(originalWorker).includes("background/features/background-research-memory-export.js"));
  assert(test.pruneSettings(originalOptions).includes('data-dsq-feature-panel="bulk-chat-research"'));
  assert(researchManifest.web_accessible_resources?.some(row=>(row.resources||[]).includes("content/bulk-chat-research-worker.js")));
  const researchIndex=test.getPackageIndex().features.find(f=>f.id==="bulk-chat-research");
  assert(researchIndex && researchIndex.defaultSelected===false && researchIndex.defaultUpdatesEnabled===false);
  test.choose([]);
  console.log("PASS: v0.2.86 Research Export runtime, worker, Settings and background are independently packaged");


  // Stage 15: optional modules are intentionally absent from startup scripts.
  // When selected, Custom must ship each module as an accessible import.
  const lazyCases=[
    ["memory-manager","content/memory-manager.js"],
    ["favorites-recovery","content/favorites-recovery.js"],
    ["chat-export","content/chat-export.js"],
    ["bulk-chat-research","content/bulk-chat-research.js"],
    ["quick-panel","content/quick-panel.js"],
    ["context-keeper","content/context-keeper.js"]
  ];
  test.choose([]);
  let lazyManifest=test.manifest();
  assert(lazyManifest.content_scripts.some(cs=>(cs.js||[]).includes("content/on-demand-modules.js")), "Shared optional loader must be present");
  for(const [id,file] of lazyCases){
    assert(!lazyManifest.web_accessible_resources?.some(row=>(row.resources||[]).includes(file)), "Unselected lazy module exposed: "+file);
    test.choose([id]);
    const lazyPlan=test.plan();
    const selectedManifest=test.manifest();
    assert(lazyPlan.chosen.has(file), "Selected lazy module omitted: "+file);
    assert(!selectedManifest.content_scripts.some(cs=>(cs.js||[]).includes(file)), "Lazy module injected at startup: "+file);
    assert(selectedManifest.web_accessible_resources?.some(row=>(row.resources||[]).includes(file)), "Selected lazy module unavailable for import: "+file);
    test.choose([]);
  }
  console.log("PASS: v0.2.86 Stage 15 on-demand runtime packaging and omission");


  // Stage 16: separately owned optional community data and creator optimizer.
  test.choose([]);
  let stage16Plan=test.plan(), stage16Manifest=test.manifest();
  for(const file of ["content/archive-community-themes.js","content/character-token-optimizer.js",
                     "background/features/background-community-themes.js",
                     "settings/feature-panels/archive-community-themes.js",
                     "settings/feature-panels/character-token-optimizer.js"]){
    assert(!stage16Plan.chosen.has(file), "Unselected Stage 16 feature included: "+file);
  }
  assert(!test.pruneBackground(originalWorker).includes("background/features/background-community-themes.js"),
    "Unselected community theme worker must be removed entirely");
  assert(!test.pruneSettings(originalOptions).includes('data-dsq-feature-panel="archive-community-themes"'));
  assert(!test.pruneSettings(originalOptions).includes('data-dsq-feature-panel="character-token-optimizer"'));
  test.choose(["archive-community-themes"]);
  stage16Plan=test.plan();stage16Manifest=test.manifest();
  assert(test.recipe().selectedFeatures.includes("cards"), "Community Themes requires Cards");
  for(const file of ["content/archive-community-themes.js","background/features/background-community-themes.js",
                     "settings/feature-panels/archive-community-themes.js"])
    assert(stage16Plan.chosen.has(file),"Selected Community Themes asset missing: "+file);
  assert(test.pruneBackground(originalWorker).includes('if (dsqBackgroundHasFeature("archive-community-themes")) importScripts("background/features/background-community-themes.js");'));
  assert(stage16Manifest.web_accessible_resources?.some(row=>(row.resources||[]).includes("content/archive-community-themes.js")));
  assert(!stage16Manifest.content_scripts.some(cs=>(cs.js||[]).includes("content/archive-community-themes.js")));
  assert(test.pruneSettings(originalOptions).includes('data-dsq-feature-panel="archive-community-themes"'));
  test.choose(["character-token-optimizer"]);
  stage16Plan=test.plan();stage16Manifest=test.manifest();
  assert(stage16Plan.chosen.has("content/character-token-optimizer.js"));
  assert(stage16Plan.chosen.has("settings/feature-panels/character-token-optimizer.js"));
  assert(!stage16Plan.chosen.has("background/features/background-community-themes.js"));
  assert(stage16Manifest.web_accessible_resources?.some(row=>(row.resources||[]).includes("content/character-token-optimizer.js")));
  assert(!stage16Manifest.content_scripts.some(cs=>(cs.js||[]).includes("content/character-token-optimizer.js")));
  assert(test.pruneSettings(originalOptions).includes('data-dsq-feature-panel="character-token-optimizer"'));
  test.choose([]);
  console.log("PASS: Stage 16 community themes and creator optimizer package independently");

  // v0.3.12 shared dashboard and explicit optional feature ownership.
  test.choose([]);
  const statsPlan=test.plan(),statsManifest=test.manifest();
  for(const file of ["your-stats.html","your-stats.css","your-stats.js","content/your-stats-native.js","shared/protected-conversations.js","shared/your-stats-storage.js","background/features/background-idle-scan.js"])
    assert(statsPlan.chosen.has(file),"Missing shared Stats asset: "+file);
  assert(statsManifest.web_accessible_resources.some(row=>(row.resources||[]).includes("your-stats.html")));
  for(const file of ["shared/your-stats-actions.js","background/features/background-stats-actions.js"]){
    assert(!statsPlan.chosen.has(file),"Unselected Stats action file: "+file);
    assert(!test.pruneBackground(originalWorker).includes(file));
  }
  assert(!test.pruneBackground(originalWorker).includes("background/features/background-sct-inspector.js"));
  assert.equal(test.recipe().selectedFeatures.length,0);
  assert(statsPlan.chosen.has("background/features/background-opened-lifecycle.js"));
  for(const p of ["sct-lookup.html","sct-lookup.css","sct-lookup.js"])assert(!statsPlan.chosen.has(p));
  test.choose(["daily-message-limit"]);
  for(const file of ["shared/your-stats-actions.js","background/features/background-stats-actions.js"]){assert(test.plan().chosen.has(file));assert(test.pruneBackground(originalWorker).includes(file));}
  test.choose(["card-workflow"]);
  for(const p of ["sct-lookup.html","sct-lookup.css","sct-lookup.js"])assert(test.plan().chosen.has(p));
  test.choose(["personas"]);
  assert(test.plan().chosen.has("shared/persona-rules.js"));
  assert(test.manifest().content_scripts.some(cs=>(cs.js||[]).includes("shared/persona-rules.js")));
  test.choose([]);
  assert(!test.manifest().content_scripts.some(cs=>(cs.js||[]).includes("shared/persona-rules.js")));
  console.log("PASS: v0.3.29 shared Stats, optional action handlers, Persona rules and SCT lookup page");
  // Survey regression: descriptions, search goals, explicit selection and verified dependency closure.
  const goals={"restore a Persona":"persona-full-backup","automatic Persona selection":"personas","generation details":"generation-metadata","hide bots I already played":"opened-chats","organize conversations":"chat-organizer","reduce lag":"performance-mode","back up Lorebooks":"lorebook-backup","automatic voice playback":"auto-voice","preserve story continuity":"context-keeper"};
  for(const [query,id] of Object.entries(goals))assert(test.search(query).includes(id),'Goal search missing '+id+': '+query);
  test.choose(["persona-full-backup"]);
  assert(!test.recipe().selectedFeatures.includes("persona-organizer"));
  assert(!test.recipe().selectedFeatures.includes("personas"));
  assert.deepEqual([...test.recipe().explicitFeatures],["persona-full-backup"]);
  assert(test.plan().chosen.has("content/persona-reader.js"));
  assert(!test.plan().chosen.has("content/persona-organizer.js"));
  assert(!test.plan().chosen.has("content/personas.js"));
  for(const asset of ["content/persona-full-backup.js","content/persona-reader.js"])assert(test.manifest().web_accessible_resources.some(r=>r.resources.includes(asset)));
  const saved=JSON.stringify(test.recipe());test.choose([]);test.restore(saved);
  assert.deepEqual([...test.recipe().explicitFeatures],["persona-full-backup"]);
  test.restore(JSON.stringify({selectedFeatures:["persona-full-backup"]}));
  assert.equal(test.buildInformation().requiredFeatureIds.length,0);
  for(const preset of ["minimal-chat","discovery","organization","continuity","creator","research","performance"])assert(test.presetIds(preset).length>0);
  if(typeof process!=="undefined"&&process.env.DSQ_TEST_FULL_PACKAGE==="1"){
    const built=await test.packageBuild();
    assert(built.files.has("content/persona-full-backup.js"));
    assert(built.files.has("content/persona-reader.js"));
    assert(!built.files.has("content/persona-organizer.js"));
    assert(!built.files.has("content/personas.js"));
    // Shared Settings still imports this helper; it must not be injected into chat pages.
    assert(built.files.has("shared/persona-rules.js"));
    const builtManifest=JSON.parse(new TextDecoder().decode(built.files.get("manifest.json")));
    assert(!builtManifest.content_scripts.some(cs=>(cs.js||[]).includes("shared/persona-rules.js")));
    assert.equal(built.recipe.requiredFeatures.length,0);
    const archive=test.zip(built.files);
    assert(archive.size>0,"Generated Persona Backup package is empty");
    console.log("PASS: generated hash-verified independent Persona Backup ZIP ("+built.files.size+" files)");
  }
  test.choose(["persona-organizer"]);assert(test.plan().chosen.has("content/persona-reader.js"));
  assert(!test.plan().chosen.has("content/persona-full-backup.js"));assert(!test.plan().chosen.has("content/personas.js"));
  test.choose([]);assert(!test.plan().chosen.has("content/persona-reader.js"));
  test.choose(["mobile-bot-organizer"]);
  assert(test.recipe().selectedFeatures.includes("bot-organizer"));
  assert(test.plan().chosen.has("content/bot-organizer.js"));
  test.choose([]);
  assert.equal(test.recipe().selectedFeatures.length,0);
  pick('search').value='restore a Persona';pick('search').fire('input');
  const row=pick('list').children.find(n=>n.textContent.includes('Persona Full Backup'));
  assert(row,'Goal search row not rendered');button(row,'Info').fire('click');
  assert(pick('details').textContent.includes('shared Persona reader'));
  button(pick('details'),'Close').fire('click');assert(pick('details').hidden);
  test.choose(['mobile-bot-organizer']);
  pick('list').fire('change',{target:{dataset:{feature:'bot-organizer'},checked:false}});
  assert(!pick('review').hidden&&pick('review').textContent.includes('Mobile Bot Organizer'));
  button(pick('review'),'Cancel').fire('click');assert(test.selected().includes('mobile-bot-organizer'));
  pick('list').fire('change',{target:{dataset:{feature:'bot-organizer'},checked:false}});
  button(pick('review'),'Apply selection').fire('click');assert.equal(test.selected().length,0);
  pick('preset').value='organization';pick('recommended').fire('click');
  assert(pick('review').nodes.filter(n=>n.tagName==='input').length>=6);
  assert.equal(test.selected().length,0);
  button(pick('review'),'Apply selection').fire('click');assert(test.selected().includes('persona-full-backup'));
  test.choose([]);
  console.log("PASS: selector DOM simulation, review cancellation and confirmation, editable preset");
  console.log("PASS: survey metadata search, dependency closure, recipe migration, goal presets and build provenance");
  console.log("Verified v"+data.version+" with "+test.count()+" real feature contracts");
})().catch(err=>{console.error(err);process.exitCode=1;});
