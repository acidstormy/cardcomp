// Points this copy of CardComp at your own GitHub account. Run once, before the first push:
//   node setup.js --github acidstormy
const fs=require("fs"), path=require("path");
const i=process.argv.indexOf("--github"), name=i>0 ? process.argv[i+1] : "";
if(!/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/.test(name||"")){ console.error("Usage: node setup.js --github acidstormy   (the name in github.com/acidstormy)"); process.exit(1); }
const SKIP=/^(\.git|node_modules|pic)$/, TEXT=/\.(js|html|json|kt|md|yml)$/, UP="YOUR-GITHUB-"+"NAME", LOW=UP.toLowerCase(); let n=0;
(function walk(d){ for(const e of fs.readdirSync(d,{withFileTypes:true})){ const p=path.join(d,e.name);
  if(e.isDirectory()){ if(!SKIP.test(e.name)) walk(p); continue; }
  if(!TEXT.test(e.name) || e.name==="data.json") continue;
  const a=fs.readFileSync(p,"utf8"), b=a.split(UP).join(name).split(LOW).join(name.toLowerCase());
  if(a!==b){ fs.writeFileSync(p,b); n++; } } })(__dirname);
console.log(n ? `Done: ${n} files now point at ${name}. Your page will be https://${name.toLowerCase()}.github.io/cardcomp/` : "Nothing to change: setup was already run.");
