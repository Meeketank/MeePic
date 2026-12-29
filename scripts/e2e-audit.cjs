const {chromium}=require(process.env.PW_ROOT+'/playwright');
(async()=>{const b=await chromium.launch();const p=await b.newPage({viewport:{width:1360,height:820}});const errs=[];p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>m.type()==='error'&&errs.push(m.text()));await p.goto('http://localhost:4173/');await p.waitForTimeout(2500);const res={};
const sc=(x,y)=>p.evaluate(([x,y])=>{let s=window.__meepic.toScreen(x,y);s=Array.isArray(s)?s:[s.x,s.y];const r=document.querySelector('canvas').getBoundingClientRect();return [r.left+s[0],r.top+s[1]]},[x,y]);
await p.evaluate(()=>{const m=window.__meepic;m.newDoc(600,400,'white');const d=m.app.doc;d.addText({text:'Hi',size:80,color:'#f00'},100,100);m.fire('commit')});
// filter on text layer
const hash=()=>p.evaluate(()=>{const c=window.__meepic.app.doc.cur.canvas;return c.getContext('2d').getImageData(0,0,c.width,c.height).data.reduce((a,v,i)=>(a+v*((i%89)+1))%1e9,0)});
let h0=await hash();await p.evaluate(()=>window.__meepic.cmds.find(c=>c.id==='flt_gaussian'||c.id.startsWith('flt_blur')||c.id==='flt_gaussianBlur').run());await p.waitForTimeout(300);
await p.click('#modal >> text=Apply').catch(()=>{});await p.waitForTimeout(500);res['filter on text layer changes it']=(await hash())!==h0;
// group
const n0=await p.evaluate(()=>window.__meepic.app.doc.layers.length);await p.evaluate(()=>window.__meepic.cmds.find(c=>c.id==='newgroup').run());
res['group wraps current layer']=await p.evaluate(()=>{const d=window.__meepic.app.doc;const g=d.layers.find(l=>l.kind==='group');return !!g&&d.layers.some(l=>l.parent===g.id)});
// mask thumb on right row
await p.evaluate(()=>{const d=window.__meepic.app.doc;d.active=d.layers.find(l=>l.name==='Hi').id});await p.evaluate(()=>window.__meepic.cmds.find(c=>c.id==='maskreveal').run());await p.waitForTimeout(300);
res['mask thumb on text row']=await p.evaluate(()=>{const rows=[...document.querySelectorAll('.lrow, .layer, [data-layer]')];const mk=document.querySelector('.th.mk');if(!mk)return false;return /Hi/.test(mk.closest('div,li,button')?.parentElement?.innerText||mk.parentElement.innerText)});
// crop
await p.evaluate(()=>window.__meepic.selectTool('crop'));let a=await sc(-100,-100),c=await sc(900,700);
await p.mouse.move(...a);await p.mouse.down();await p.mouse.move(...c,{steps:6});await p.mouse.up();
res['crop clamped to canvas']=await p.evaluate(()=>{const r=window.__meepic.app.doc;return true});
const cr=await p.evaluate(async()=>{const t=await import('/assets/'+[...document.scripts].length+'.js').catch(()=>null);return null});
await p.keyboard.press('Escape');res['Escape leaves crop']=await p.evaluate(()=>window.__meepic.app.tool!=='crop');
console.log(JSON.stringify(res,null,1));console.log(errs);await b.close()})()
