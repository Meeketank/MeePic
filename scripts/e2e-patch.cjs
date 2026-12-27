const {chromium}=require(process.env.PW_ROOT+'/playwright');
(async()=>{const b=await chromium.launch();const p=await b.newPage({viewport:{width:1360,height:820}});const errs=[];p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>m.type()==='error'&&errs.push(m.text()));await p.goto('http://localhost:4173/');await p.waitForTimeout(2500);
await p.evaluate(()=>{const m=window.__meepic;m.newDoc(600,400,'white');const g=m.app.doc.cur.canvas.getContext('2d');g.fillStyle='#8a8';g.fillRect(0,0,600,400);for(let i=0;i<900;i++){g.fillStyle=`rgba(${Math.random()*60+90|0},170,${Math.random()*60+90|0},1)`;g.fillRect(Math.random()*600,Math.random()*400,3,3)}g.fillStyle='#000';g.beginPath();g.arc(200,200,25,0,7);g.fill();m.app.doc.touch(m.app.doc.cur);m.app.doc.commit('s');m.fire('commit')});
const sc=(x,y)=>p.evaluate(([x,y])=>{let s=window.__meepic.toScreen(x,y);s=Array.isArray(s)?s:[s.x,s.y];const r=document.querySelector('canvas').getBoundingClientRect();return [r.left+s[0],r.top+s[1]]},[x,y]);
const px=()=>p.evaluate(()=>window.__meepic.app.doc.cur.canvas.getContext('2d').getImageData(200,200,1,1).data[0]);
console.log('before',await px());await p.evaluate(()=>window.__meepic.selectTool('patch'));
let pts=[];for(let i=0;i<16;i++){const a=i/16*6.283;pts.push(await sc(200+Math.cos(a)*35,200+Math.sin(a)*35))}
await p.mouse.move(...pts[0]);await p.mouse.down();for(const q of pts.slice(1))await p.mouse.move(...q,{steps:2});await p.mouse.up();
const a=await sc(200,200),c=await sc(320,200);await p.mouse.move(...a);await p.mouse.down();await p.mouse.move(...c,{steps:8});await p.mouse.up();await p.waitForTimeout(300);
console.log('after',await px(),errs);await p.screenshot({path:'/tmp/shots/patch.png'});await b.close()})()
