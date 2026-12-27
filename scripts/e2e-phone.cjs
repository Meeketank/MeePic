// Phone emulation: touch draw, pinch zoom, two-finger pan, layers sheet, menu, export. Run against vite preview on 4173.
const {chromium,devices}=require(process.env.PW_ROOT+'/playwright');
(async()=>{const b=await chromium.launch();const ctx=await b.newContext({...devices['iPhone 13'],serviceWorkers:'block'});const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>m.type()==='error'&&errs.push(m.text()));
const cdp=await ctx.newCDPSession(p);const tp=(type,pts)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:pts.map((q,i)=>({x:q[0],y:q[1],id:i}))});
const res={};const ok=(k,v)=>{res[k]=!!v};
await p.goto('http://localhost:4173/');await p.waitForTimeout(2500);
await p.tap('#heroNew');await p.waitForTimeout(400);await p.tap('text=Create');await p.waitForTimeout(600);
ok('editor open',await p.evaluate(()=>document.body.dataset.view==='app'));
const rect=await p.evaluate(()=>{const r=document.querySelector('canvas').getBoundingClientRect();return [r.left,r.top,r.width,r.height]});
const cx=rect[0]+rect[2]/2,cy=rect[1]+rect[3]/2;
const hash=()=>p.evaluate(()=>{const c=window.__meepic.app.doc.cur.canvas;return c.getContext('2d').getImageData(0,0,c.width,c.height).data.reduce((a,v,i)=>(a+v*((i%89)+1))%1e9,0)});
await p.evaluate(()=>{window.__meepic.selectTool('brush');window.__meepic.app.fg='#ff0000'});
let h0=await hash();await tp('touchStart',[[cx-60,cy]]);for(let i=1;i<=10;i++){await tp('touchMove',[[cx-60+i*12,cy+i*3]]);await p.waitForTimeout(16)}await tp('touchEnd',[]);await p.waitForTimeout(200);
ok('touch draw',(await hash())!==h0);
const hAfterDraw=await hash();const z0=await p.evaluate(()=>window.__meepic.app.zoom),px0=await p.evaluate(()=>window.__meepic.app.px);
await tp('touchStart',[[cx-40,cy],[cx+40,cy]]);for(let i=1;i<=10;i++){await tp('touchMove',[[cx-40-i*8,cy],[cx+40+i*8,cy]]);await p.waitForTimeout(16)}await tp('touchEnd',[]);await p.waitForTimeout(200);
const z1=await p.evaluate(()=>window.__meepic.app.zoom);ok('pinch zoom in',z1>z0*1.3);
const px1=await p.evaluate(()=>window.__meepic.app.px);
await tp('touchStart',[[cx-20,cy],[cx+20,cy]]);for(let i=1;i<=10;i++){await tp('touchMove',[[cx-20+i*6,cy+i*4],[cx+20+i*6,cy+i*4]]);await p.waitForTimeout(16)}await tp('touchEnd',[]);await p.waitForTimeout(200);
ok('two-finger pan',(await p.evaluate(()=>window.__meepic.app.px))!==px1);
ok('gestures did not paint',(await hash())===hAfterDraw);
await p.tap('.fab, #fab, [aria-label="Layers"]').catch(()=>{});await p.waitForTimeout(400);
await p.screenshot({path:'/tmp/shots/phone-sheet.png'});
ok('no overflow',await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
console.log(JSON.stringify(res));console.log('errors',errs);await b.close()})()
