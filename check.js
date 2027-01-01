// Quick check before every push: node check.js
const fs=require("fs"), path=require("path"), vm=require("vm"); let bad=0;
const ok=(c,m)=>{ console.log((c?"ok    ":"FAIL  ")+m); if(!c) bad++; };
const files=[]; (function walk(d){ for(const e of fs.readdirSync(d,{withFileTypes:true})){ if(/^(\.git|node_modules)$/.test(e.name)) continue; const p=path.join(d,e.name); e.isDirectory()?walk(p):files.push(p); } })(__dirname);
const rel=p=>path.relative(__dirname,p), read=p=>fs.readFileSync(p,"utf8"), text=files.filter(p=>/\.(js|html|json|kt|kts|yml|md|txt|csv)$/.test(p) && !/data\.json$|\.min\.js$/.test(p));
for(const p of files.filter(p=>/\.js$/.test(p) && !/\.min\.js$/.test(p))){ try{ new vm.Script(read(p),{filename:rel(p)}); }catch(e){ ok(false,rel(p)+": "+e.message); } }
const h=read(path.join(__dirname,"index.html")), i=h.lastIndexOf("<script>"), app=h.slice(i+8,h.indexOf("</script>",i));
try{ new vm.Script(app); ok(true,"the page's code is valid"); }catch(e){ ok(false,"index.html: "+e.message); }
const mark="YOUR-GITHUB-"+"NAME"; const left=text.filter(p=>read(p).toUpperCase().includes(mark)).map(rel); ok(!left.length, left.length?"run setup.js first, still unset in: "+left.join(", "):"points at your GitHub account");
const keys=text.filter(p=>/github_pat_[A-Za-z0-9_]{20,}|ghp_[A-Za-z0-9]{20,}|sk-ant-[A-Za-z0-9_-]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY/.test(read(p))).map(rel); ok(!keys.length, keys.length?"a key or token is in: "+keys.join(", ")+". This repo is public. Take it out and make a new one.":"no keys or tokens in the files");
const logs=files.filter(p=>/^(log-.*\.json|purchases.*\.csv|CardComp share.*\.csv|CardComp scans.*|BUY-RATES\.md|.*\.jks)$/i.test(path.basename(p))).map(rel); ok(!logs.length, logs.length?"private files that do not belong in a public repo: "+logs.join(", "):"no private files");
const m=JSON.parse(read(path.join(__dirname,"extension/manifest.json"))), need=[m.background.service_worker,m.side_panel.default_path,m.options_page].concat(...m.content_scripts.map(c=>c.js)); const gone=need.filter(f=>!fs.existsSync(path.join(__dirname,"extension",f))); ok(!gone.length, gone.length?"extension files missing: "+gone.join(", "):"the extension has all its files");
// the bid rule itself
const a=app.indexOf("//BIDMODEL-BEGIN"), b=app.indexOf("//BIDMODEL-END"); let pct=65; const c=vm.createContext({ getNum:()=>pct, normCtx:x=>x||{}, netRegular:x=>x*0.86-1.5, buildSealedFeeTiers:()=>null, Date, Math });
vm.runInContext(app.slice(a,b)+";this.T={bidFor,wholeBid,npOf}",c); const T=c.T; let wrong=0;
for(pct of [10,50,65,75,90,100]) for(const mk of [1,4.99,12.34,50,149.5,400]){ const w=T.wholeBid(T.bidFor(mk,{cond:"NM"})); if(w>mk*pct/100+1e-6 || w>Math.max(0,T.npOf(mk,{cond:"NM"}))+1e-6) wrong++; }
ok(!wrong,"a bid is never over your % of market, and never over break-even");
console.log(bad?`\n${bad} to fix before you push.`:"\nAll good."); process.exit(bad?1:0);
