const http=require('http'),fs=require('fs'),path=require('path'),{spawn}=require('child_process'),{chromium}=require('playwright');
const ROOT=__dirname;const [mode,...rest]=process.argv.slice(2);const A={};for(let i=0;i<rest.length;i+=2)A[rest[i].slice(2)]=rest[i+1];
const FPS=30,W=1080,H=1920;
const MIME={'.html':'text/html','.js':'application/javascript','.webp':'image/webp','.png':'image/png','.jpg':'image/jpeg','.hdr':'application/octet-stream','.json':'application/json'};
const srv=http.createServer((q,r)=>{let p=decodeURIComponent(new URL(q.url,'http://x').pathname);const f=path.join(ROOT,p==='/'?'scene.html':p);
 fs.readFile(f,(e,d)=>{if(e){r.statusCode=404;return r.end()}r.setHeader('Content-Type',MIME[path.extname(f)]||'application/octet-stream');r.end(d)})});
(async()=>{await new Promise(r=>srv.listen(0,'127.0.0.1',r));
 const b=await chromium.launch({args:['--use-gl=angle','--use-angle=gl-egl','--ignore-gpu-blocklist','--disable-gpu-watchdog'],env:{...process.env,GALLIUM_DRIVER:'llvmpipe'}});
 const p=await b.newPage({viewport:{width:W,height:H}});p.on('pageerror',e=>console.log('[pageerror]',e.message));p.on('console',m=>{if(m.type()==='error')console.log('[console]',m.text())});
 await p.goto(`http://127.0.0.1:${srv.address().port}/scene.html`);await p.waitForFunction(()=>window.__ready===true||window.__error,null,{timeout:300000});
 const err=await p.evaluate(()=>window.__error);if(err){console.log('INIT ERROR',err);process.exit(2)}
 const seek=async t=>{const t0=Date.now();await p.evaluate(t=>window.seek(t),t);return Date.now()-t0};
 if(mode==='stills'){fs.mkdirSync(A.outdir,{recursive:true});for(const t of A.times.split(',').map(Number)){const ms=await seek(t);await p.screenshot({path:path.join(A.outdir,`t${t.toFixed(2).padStart(6,'0')}.png`)});console.log('still',t,ms+'ms')}}
 else if(mode==='bench'){await seek(0);for(const t of A.times.split(',').map(Number)){const ms=await seek(t);console.log('bench t='+t,ms+'ms')}}
 else{const from=+(A.from||0),to=+(A.to||58*FPS);const ff=spawn('ffmpeg',['-y','-loglevel','error','-f','image2pipe','-vcodec','png','-r',String(FPS),'-i','-','-c:v','libx264','-preset','medium','-crf','17','-pix_fmt','yuv420p','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709','-movflags','+faststart',A.out],{stdio:['pipe','inherit','inherit']});
  const t0=Date.now();for(let f=from;f<to;f++){await seek(f/FPS);const buf=await p.screenshot({type:'png'});if(!ff.stdin.write(buf))await new Promise(r=>ff.stdin.once('drain',r));if((f-from)%60===59)console.log(`frame ${f+1}/${to} ${((Date.now()-t0)/1000/(f-from+1)).toFixed(2)}s/f`)}
  ff.stdin.end();await new Promise(r=>ff.on('close',r));console.log('done')}
 await b.close();srv.close()})();
