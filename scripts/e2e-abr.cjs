const {chromium}=require(process.env.PW_ROOT+'/playwright');
const u16=n=>[(n>>8)&255,n&255],u32=n=>[(n>>>24)&255,(n>>16)&255,(n>>8)&255,n&255];
// 40x40 brush tip shaped like a plus sign
const w=40,h=40,px=[];for(let y=0;y<h;y++)for(let x=0;x<w;x++)px.push((Math.abs(x-20)<4||Math.abs(y-20)<4)?255:0);
const brush=[...new Array(301).fill(0),...u32(0),...u32(0),...u32(h),...u32(w),...u16(8),0,...px];const pad=(4-brush.length%4)%4;const samp=[...u32(brush.length),...brush,...new Array(pad).fill(0)];
const file=Buffer.from([...u16(6),...u16(2),0x38,0x42,0x49,0x4d,0x73,0x61,0x6d,0x70,...u32(samp.length),...samp]);
(async()=>{const b=await chromium.launch();const p=await b.newPage({viewport:{width:1360,height:820}});const errs=[];p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>m.type()==='error'&&errs.push(m.text()));await p.goto('http://localhost:4173/');await p.waitForTimeout(2500);
await p.evaluate(()=>window.__meepic.newDoc(300,300,'white'));
const [fc]=await Promise.all([p.waitForEvent('filechooser'),p.evaluate(()=>{window.__meepic.cmds.find(c=>c.id==='abr').run()})]);await fc.setFiles({name:'plus.abr',mimeType:'application/octet-stream',buffer:file});await p.waitForTimeout(600);
await p.evaluate(()=>{const m=window.__meepic;m.app.fg='#000000';m.setOpt&&0});
const sc=(x,y)=>p.evaluate(([x,y])=>{let s=window.__meepic.toScreen(x,y);s=Array.isArray(s)?s:[s.x,s.y];const r=document.querySelector('canvas').getBoundingClientRect();return [r.left+s[0],r.top+s[1]]},[x,y]);
const a=await sc(150,150);await p.mouse.move(...a);await p.mouse.down();await p.mouse.up();await p.waitForTimeout(300);
const r=await p.evaluate(()=>{const c=window.__meepic.app.doc.cur.canvas,g=c.getContext('2d');const at=(x,y)=>g.getImageData(x,y,1,1).data[0];return {tool:window.__meepic.app.tool,preset:window.__meepic.app.opts.brush?.preset,centre:at(150,150),arm:at(150+15,150),corner:at(150+15,150+15)}});
console.log(JSON.stringify(r),'(plus shape: arm dark, corner white)',errs);await b.close()})()
