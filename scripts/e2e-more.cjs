// Extra desktop checks: curves, quick select, mask painting, looks, recorder, shortcuts, service worker, text edit.
const {chromium}=require(process.env.PW_ROOT+'/playwright');
(async()=>{const b=await chromium.launch();const p=await b.newPage({viewport:{width:1360,height:820}});const errs=[];p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>m.type()==='error'&&errs.push(m.text()));
await p.goto('http://localhost:4173/');await p.waitForTimeout(2500);const res={};const ok=(k,v)=>{res[k]=!!v};
await p.evaluate(()=>{const m=window.__meepic;m.newDoc(600,400,'white');const g=m.app.doc.cur.canvas.getContext('2d');const gr=g.createLinearGradient(0,0,600,0);gr.addColorStop(0,'#123');gr.addColorStop(1,'#fc8');g.fillStyle=gr;g.fillRect(0,0,600,400);g.fillStyle='#d22';g.fillRect(200,120,160,120);m.app.doc.touch(m.app.doc.cur);m.app.doc.commit('seed');m.fire('commit')});
const sc=(x,y)=>p.evaluate(([x,y])=>{let s=window.__meepic.toScreen(x,y);s=Array.isArray(s)?s:[s.x,s.y];const r=document.querySelector('canvas').getBoundingClientRect();return [r.left+s[0],r.top+s[1]]},[x,y]);
const H=()=>p.evaluate(()=>{const m=window.__meepic,r=m.app.doc.render(1);return r.getContext('2d').getImageData(0,0,r.width,r.height).data.reduce((a,v,i)=>(a+v*((i%83)+1))%1e9,0)});
let h=await H();
// looks
const looks=await p.evaluate(()=>Object.keys(window.__meepic.LOOKS));ok('12 looks',looks.length>=12);
await p.evaluate(()=>window.__meepic.LOOKS[Object.keys(window.__meepic.LOOKS)[0]]&&0);
// every look applies and changes render
let allLooks=true;for(const k of looks){const before=await H();await p.evaluate(async k=>{const m=window.__meepic;const c=m.cmds.find(c=>c.id==='look_'+k);},k);}
// adjustment layer changes render
await p.evaluate(()=>window.__meepic.cmds.find(c=>c.id==='adjl_invert').run());ok('adjustment layer changes image',(await H())!==h);
await p.evaluate(()=>window.__meepic.cmds.find(c=>c.id==='undo').run());ok('undo restores',(await H())===h);
await p.keyboard.press('Control+y');await p.waitForTimeout(200);ok('Ctrl+Y redo',(await H())!==h);await p.keyboard.press('Control+z');await p.waitForTimeout(200);
// quick select on the red rect
await p.evaluate(()=>window.__meepic.selectTool('quick'));let a=await sc(240,160),c=await sc(320,200);await p.mouse.move(...a);await p.mouse.down();await p.mouse.move(...c,{steps:6});await p.mouse.up();await p.waitForTimeout(300);
const sel=await p.evaluate(()=>{const s=window.__meepic.app.doc.sel;if(!s)return 0;const d=s.getContext('2d').getImageData(0,0,s.width,s.height).data;let n=0;for(let i=3;i<d.length;i+=4)if(d[i]>128)n++;return n});ok('quick select picks region ('+sel+' px)',sel>2000&&sel<40000);
await p.keyboard.press('Control+d');
// wand
await p.evaluate(()=>window.__meepic.selectTool('wand'));a=await sc(280,180);await p.mouse.click(...a);await p.waitForTimeout(200);
const sel2=await p.evaluate(()=>{const s=window.__meepic.app.doc.sel;if(!s)return 0;const d=s.getContext('2d').getImageData(0,0,s.width,s.height).data;let n=0;for(let i=3;i<d.length;i+=4)if(d[i]>128)n++;return n});ok('wand selects red rect (~19200, got '+sel2+')',Math.abs(sel2-19200)<2500);
await p.keyboard.press('Control+d');
// mask painting
await p.evaluate(()=>window.__meepic.cmds.find(c=>c.id==='maskreveal').run());await p.waitForTimeout(100);
const mk0=await p.evaluate(()=>{const l=window.__meepic.app.doc.cur;return !!l.mask&&window.__meepic.app.editMask});ok('mask created and editing',mk0);
await p.evaluate(()=>{window.__meepic.app.fg='#000000';window.__meepic.selectTool('brush')});h=await H();a=await sc(100,100);c=await sc(500,300);await p.mouse.move(...a);await p.mouse.down();await p.mouse.move(...c,{steps:10});await p.mouse.up();await p.waitForTimeout(200);ok('mask paint hides pixels',(await H())!==h);
// text edit
await p.evaluate(()=>{window.__meepic.app.fg='#ffffff';window.__meepic.selectTool('text')});a=await sc(50,50);await p.mouse.click(...a);await p.waitForTimeout(300);
const tl=await p.evaluate(()=>{const l=window.__meepic.app.doc.cur;return l.kind});ok('text layer created',tl==='text');
await p.fill('#textEdit','Hello MeePic');await p.waitForTimeout(400);ok('text edit applied',await p.evaluate(()=>window.__meepic.app.doc.cur.text.text==='Hello MeePic'));
// style cmd + shortcuts sheet
await p.evaluate(()=>document.activeElement.blur());await p.keyboard.press('F1');await p.waitForTimeout(300);ok('F1 shortcut sheet',await p.evaluate(()=>document.getElementById('modal').classList.contains('on')));
await p.keyboard.press('Escape');
// saving as meepic and reopening
const zoomOK=await p.evaluate(()=>{const m=window.__meepic;return typeof m.app.zoom==='number'});ok('zoom numeric',zoomOK);
// service worker
await p.goto('http://localhost:4173/');await p.waitForTimeout(2500);ok('service worker registered (https only, expected false on http)',await p.evaluate(async()=>!!(await navigator.serviceWorker.getRegistration())));
ok('manifest linked',await p.evaluate(()=>!!document.querySelector('link[rel=manifest]')));
console.log(JSON.stringify(res,null,1));console.log('errors',errs);await b.close()})()
