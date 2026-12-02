const {chromium}=require('playwright');
async function cap(b,opts,prefix){const p=await b.newPage(opts);await p.goto('https://kadapacars.com/',{waitUntil:'networkidle',timeout:60000});
 // scroll through to trigger lazy images
 const h=await p.evaluate(()=>document.documentElement.scrollHeight);
 for(let y=0;y<h;y+=opts.viewport.height*0.7){await p.evaluate(y=>window.scrollTo(0,y),y);await p.waitForTimeout(250)}
 await p.evaluate(()=>window.scrollTo(0,0));await p.waitForTimeout(1200);
 await p.screenshot({path:`site/${prefix}_top.png`});
 // hide fixed/sticky chrome for the long capture
 await p.addStyleTag({content:'*{scroll-behavior:auto!important}'});
 await p.evaluate(()=>{for(const el of document.querySelectorAll('*')){const cs=getComputedStyle(el);if(cs.position==='fixed'||cs.position==='sticky'){el.style.setProperty('display','none','important')}}});
 await p.waitForTimeout(300);await p.screenshot({path:`site/${prefix}_full.png`,fullPage:true});
 const H=await p.evaluate(()=>document.documentElement.scrollHeight);console.log(prefix,'height',H);
 // positions of key sections (css px)
 const pos=await p.evaluate(()=>{const q=s=>{const e=document.querySelector(s);if(!e)return null;const r=e.getBoundingClientRect();return [Math.round(r.left),Math.round(r.top+scrollY),Math.round(r.width),Math.round(r.height)]};
   const byText=(tag,txt)=>{for(const e of document.querySelectorAll(tag))if(e.textContent.trim().startsWith(txt)){const r=e.getBoundingClientRect();return [Math.round(r.left),Math.round(r.top+scrollY),Math.round(r.width),Math.round(r.height)]}return null};
   return {h1:q('h1'),fleet:byText('h2','Meet the fleet'),roadtrips:byText('h2','Road trips'),how:byText('h2','How booking'),ertigaCard:(()=>{const a=document.querySelector('a[href*="maruti-suzuki-ertiga"]');let e=a;for(let i=0;i<6&&e;i++){e=e.parentElement;if(e&&e.getBoundingClientRect().height>300)break}if(!e)return null;const r=e.getBoundingClientRect();return [Math.round(r.left),Math.round(r.top+scrollY),Math.round(r.width),Math.round(r.height)]})(),book:(()=>{const a=[...document.querySelectorAll('a')].find(a=>a.textContent.trim()==='View car & check dates');if(!a)return null;const r=a.getBoundingClientRect();return [Math.round(r.left),Math.round(r.top+scrollY),Math.round(r.width),Math.round(r.height)]})()}});
 console.log(prefix,JSON.stringify(pos));await p.close()}
(async()=>{const b=await chromium.launch();
 await cap(b,{viewport:{width:390,height:844},deviceScaleFactor:3,isMobile:true,hasTouch:true,userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'},'m');
 await cap(b,{viewport:{width:1440,height:900},deviceScaleFactor:2},'d');
 // car detail page on mobile too
 const p=await b.newPage({viewport:{width:390,height:844},deviceScaleFactor:3,isMobile:true,hasTouch:true});await p.goto('https://kadapacars.com/cars/maruti-suzuki-ertiga/',{waitUntil:'networkidle',timeout:60000});await p.waitForTimeout(1000);await p.screenshot({path:'site/car_top.png'});
 await b.close()})().catch(e=>{console.error('ERR',e.message);process.exit(1)});
