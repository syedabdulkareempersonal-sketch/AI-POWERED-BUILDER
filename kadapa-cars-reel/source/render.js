const http=require('http'),fs=require('fs'),path=require('path'),{spawn}=require('child_process'),{chromium}=require('playwright');
const ROOT=__dirname, FONTS=path.join(ROOT,'..','dvd','fontpkgs','node_modules','@fontsource');
const [mode,...rest]=process.argv.slice(2); const A={}; for(let i=0;i<rest.length;i+=2)A[rest[i].slice(2)]=rest[i+1];
const FPS=30,W=1080,H=1920,DUR=27;
const srv=http.createServer((q,r)=>{let p=decodeURIComponent(new URL(q.url,'http://x').pathname);let f=p.startsWith('/fonts/')?path.join(FONTS,p.slice(7)):path.join(ROOT,p);
 fs.readFile(f,(e,d)=>{if(e){r.statusCode=404;return r.end()}const ext=path.extname(f);r.setHeader('Content-Type',{'.html':'text/html','.woff2':'font/woff2','.webp':'image/webp','.png':'image/png'}[ext]||'application/octet-stream');r.end(d)})});
(async()=>{await new Promise(r=>srv.listen(0,'127.0.0.1',r));
 const b=await chromium.launch();const p=await b.newPage({viewport:{width:W,height:H}});
 await p.goto(`http://127.0.0.1:${srv.address().port}/reel.html`);await p.evaluate(()=>document.fonts.ready);await p.waitForFunction(()=>window.__ready);
 console.log('animations:',await p.evaluate(()=>window.seek(0)));
 if(mode==='stills'){fs.mkdirSync(A.outdir,{recursive:true});for(const t of A.times.split(',').map(Number)){await p.evaluate(t=>window.seek(t),t);await p.screenshot({path:path.join(A.outdir,`t${t.toFixed(2)}.png`)});}}
 else{const ff=spawn('ffmpeg',['-y','-loglevel','error','-f','image2pipe','-vcodec','png','-r',String(FPS),'-i','-','-c:v','libx264','-preset','medium','-crf','18','-pix_fmt','yuv420p','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709','-movflags','+faststart',A.out],{stdio:['pipe','inherit','inherit']});
  const N=DUR*FPS;for(let f=0;f<N;f++){await p.evaluate(t=>window.seek(t),f/FPS);const buf=await p.screenshot({type:'png'});if(!ff.stdin.write(buf))await new Promise(r=>ff.stdin.once('drain',r));if(f%90===0)console.log('frame',f,'/',N);}
  ff.stdin.end();await new Promise(r=>ff.on('close',r));}
 await b.close();srv.close();})();
