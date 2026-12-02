const http=require('http'),fs=require('fs'),path=require('path'),{spawn}=require('child_process'),{chromium}=require('playwright');
const ROOT=__dirname;const [mode,...rest]=process.argv.slice(2);const A={};for(let i=0;i<rest.length;i+=2)A[rest[i].slice(2)]=rest[i+1];
const FPS=30;
const srv=http.createServer((q,r)=>{const f=path.join(ROOT,decodeURIComponent(new URL(q.url,'http://x').pathname));fs.readFile(f,(e,d)=>{if(e){r.statusCode=404;return r.end()}r.setHeader('Content-Type',f.endsWith('.html')?'text/html':f.endsWith('.woff2')?'font/woff2':'application/octet-stream');r.end(d)})});
(async()=>{await new Promise(r=>srv.listen(0,'127.0.0.1',r));const b=await chromium.launch();const p=await b.newPage({viewport:{width:1080,height:1920}});
 await p.goto(`http://127.0.0.1:${srv.address().port}/overlay.html`);await p.evaluate(()=>document.fonts.ready);await p.waitForFunction(()=>window.__ready);
 const shot=async t=>{await p.evaluate(t=>window.seek(t),t);return p.screenshot({type:'png',omitBackground:true})};
 if(mode==='stills'){fs.mkdirSync(A.outdir,{recursive:true});for(const t of A.times.split(',').map(Number))fs.writeFileSync(path.join(A.outdir,`o${t.toFixed(2).padStart(6,'0')}.png`),await shot(t))}
 else{const ff=spawn('ffmpeg',['-y','-loglevel','error','-f','image2pipe','-vcodec','png','-r',String(FPS),'-i','-','-c:v','png','-pix_fmt','rgba',A.out],{stdio:['pipe','inherit','inherit']});
  const N=Math.round(+(A.dur||58)*FPS);for(let f=0;f<N;f++){const buf=await shot(f/FPS);if(!ff.stdin.write(buf))await new Promise(r=>ff.stdin.once('drain',r))}ff.stdin.end();await new Promise(r=>ff.on('close',r));console.log('overlay done',N)}
 await b.close();srv.close()})();
