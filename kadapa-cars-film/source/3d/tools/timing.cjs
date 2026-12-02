// true per-frame cost at full res: seek + screenshot, with a pixel readback to force GPU completion
const http=require('http'),fs=require('fs'),path=require('path'),{chromium}=require('playwright');
const ROOT=path.join(__dirname,'..');const rest=process.argv.slice(2);const A={};for(let i=0;i<rest.length;i+=2)A[rest[i].slice(2)]=rest[i+1];
const W=1080,H=1920;const MIME={'.html':'text/html','.js':'application/javascript','.webp':'image/webp'};
const srv=http.createServer((q,r)=>{let p=decodeURIComponent(new URL(q.url,'http://x').pathname);const f=path.join(ROOT,p==='/'?'scene.html':p);fs.readFile(f,(e,d)=>{if(e){r.statusCode=404;return r.end()}r.setHeader('Content-Type',MIME[path.extname(f)]||'application/octet-stream');r.end(d)})});
(async()=>{await new Promise(r=>srv.listen(0,'127.0.0.1',r));
 const b=await chromium.launch({args:['--use-gl=angle','--use-angle=gl-egl','--ignore-gpu-blocklist','--disable-gpu-watchdog'],env:{...process.env,GALLIUM_DRIVER:'llvmpipe'}});
 const p=await b.newPage({viewport:{width:W,height:H}});p.on('pageerror',e=>console.log('[pageerror]',e.message));
 const t0=Date.now();await p.goto(`http://127.0.0.1:${srv.address().port}/scene.html${A.query?('?'+A.query):''}`);await p.waitForFunction(()=>window.__ready===true||window.__error,null,{timeout:600000});console.log('init',Date.now()-t0,'ms');
 for(const t of (A.times||'8').split(',').map(Number)){
  await p.evaluate(t=>window.seek(t),t); // warm (compile)
  const s=Date.now();await p.evaluate(t=>window.seek(t),t);const s1=Date.now();
  const px=await p.evaluate(()=>{const c=document.querySelector('canvas');const gl=c.getContext('webgl2');const a=new Uint8Array(4);gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,a);return Array.from(a)});const s2=Date.now();
  await p.screenshot({path:path.join(A.outdir||'prev/timing',`t${t}.png`)});const s3=Date.now();
  console.log(`t=${t} seek ${s1-s}ms readback ${s2-s1}ms screenshot ${s3-s2}ms total ${s3-s}ms px=${px}`);
 }
 await b.close();srv.close()})();
