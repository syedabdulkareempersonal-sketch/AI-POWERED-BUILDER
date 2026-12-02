// usage: NODE_PATH=$(npm root -g) node tools/preview.js --times 1,5 --outdir prev --scale 0.5 [--params k=v]
const http=require('http'),fs=require('fs'),path=require('path'),{chromium}=require('playwright');
const ROOT=path.join(__dirname,'..');const rest=process.argv.slice(2);const A={};for(let i=0;i<rest.length;i+=2)A[rest[i].slice(2)]=rest[i+1];
const scale=+(A.scale||0.5),W=Math.round(1080*scale),H=Math.round(1920*scale);
const MIME={'.html':'text/html','.js':'application/javascript','.webp':'image/webp','.png':'image/png'};
const srv=http.createServer((q,r)=>{let p=decodeURIComponent(new URL(q.url,'http://x').pathname);const f=path.join(ROOT,p==='/'?'scene.html':p);fs.readFile(f,(e,d)=>{if(e){r.statusCode=404;return r.end()}r.setHeader('Content-Type',MIME[path.extname(f)]||'application/octet-stream');r.end(d)})});
(async()=>{await new Promise(r=>srv.listen(0,'127.0.0.1',r));
 const b=await chromium.launch({args:['--use-gl=angle','--use-angle=gl-egl','--ignore-gpu-blocklist','--disable-gpu-watchdog'],env:{...process.env,GALLIUM_DRIVER:'llvmpipe'}});
 const p=await b.newPage({viewport:{width:W,height:H}});p.on('pageerror',e=>console.log('[pageerror]',e.message));p.on('console',m=>{if(m.type()==='error'||m.type()==='warning')console.log('['+m.type()+']',m.text())});
 const t0=Date.now();await p.goto(`http://127.0.0.1:${srv.address().port}/scene.html${A.query?('?'+A.query):''}`);await p.waitForFunction(()=>window.__ready===true||window.__error,null,{timeout:600000});
 const err=await p.evaluate(()=>window.__error);if(err){console.log('INIT ERROR',err);process.exit(2)}
 console.log('init',Date.now()-t0,'ms');
 fs.mkdirSync(A.outdir||'prev',{recursive:true});
 for(const t of (A.times||'8').split(',').map(Number)){const s=Date.now();await p.evaluate(t=>window.seek(t),t);const ms=Date.now()-s;await p.screenshot({path:path.join(A.outdir||'prev',`t${t.toFixed(2).padStart(6,'0')}.png`)});console.log('still',t,ms+'ms')}
 if(A.eval){console.log(await p.evaluate(A.eval))}
 await b.close();srv.close()})();
