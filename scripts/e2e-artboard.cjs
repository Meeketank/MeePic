const {chromium}=require(process.env.PW_ROOT+'/playwright');
(async()=>{const b=await chromium.launch();const ctx=await b.newContext({acceptDownloads:true,viewport:{width:1360,height:820}});const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>m.type()==='error'&&errs.push(m.text()));await p.goto('http://localhost:4173/');await p.waitForTimeout(2500);
await p.evaluate(()=>window.__meepic.newDoc(400,300,'transparent'));
for(const [n,w,h,bg] of [['Post',300,200,'#ffffff'],['Story',150,260,'#ffcc00']]){await p.evaluate(([n,w,h,bg])=>{const m=window.__meepic;m.cmds.find(c=>c.id==='artboard').run()},[n,w,h,bg]);await p.waitForTimeout(250);
 const inputs=await p.$$('#modal input');const vals=[n,null,w,h,bg];
 const txt=await p.$('#modal input[type=text]');await txt.fill(n);const nums=await p.$$('#modal input[type=number]');await nums[0].fill(String(w));await nums[1].fill(String(h));
 await p.evaluate(bg=>{const c=document.querySelector('#modal input[type=color]');c.value=bg;c.dispatchEvent(new Event('input',{bubbles:true}))},bg);
 await p.click('#modal >> text=Create');await p.waitForTimeout(300);
 await p.evaluate(()=>{const m=window.__meepic;m.app.doc.addShape({kind:'rect',w:60,h:60,fill:'#e11'},20,20)});}
const info=await p.evaluate(()=>{const d=window.__meepic.app.doc;return {size:[d.w,d.h],boards:d.layers.filter(l=>l.board).map(l=>[l.name,l.board.x,l.board.w,l.board.h]),kids:d.layers.filter(l=>l.parent).length}});
const downloads=[];p.on('download',d=>downloads.push(d.suggestedFilename()));
await p.evaluate(()=>{window.__meepic.cmds.find(c=>c.id==='exportboards').run()});await p.waitForTimeout(2500);
await p.screenshot({path:'/tmp/shots/artboards.png'});
console.log(JSON.stringify(info),downloads,errs);await b.close()})()
