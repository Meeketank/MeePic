const {chromium}=require(process.env.PW_ROOT+'/playwright');
(async()=>{const b=await chromium.launch();const p=await b.newPage({viewport:{width:1360,height:820}});const errs=[];p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>m.type()==='error'&&errs.push(m.text()));
await p.goto('http://localhost:4173/');await p.waitForTimeout(2500);
await p.evaluate(()=>{const m=window.__meepic;m.newDoc(600,400,'white');const d=m.app.doc,l=d.cur,g=l.canvas.getContext('2d');for(let i=0;i<40;i++){g.fillStyle=`hsl(${i*9},80%,50%)`;g.fillRect(i*15,0,15,400)}g.fillStyle='#000';g.fillRect(200,100,150,120);d.touch(l);m.fire('commit')});
await p.waitForTimeout(300);
const snap=()=>p.evaluate(()=>{const l=window.__meepic.app.doc.cur,c=l.canvas;return c.getContext('2d').getImageData(0,0,c.width,c.height).data.reduce((a,v,i)=>(a+v*((i%97)+1))%1e9,0)});
const pos=async()=>p.evaluate(()=>{const m=window.__meepic;const f=(x,y)=>{const s=m.toScreen(x,y);return Array.isArray(s)?{x:s[0],y:s[1]}:s};const a=f(150,150),b=f(420,230);const r=document.querySelector('canvas').getBoundingClientRect();return [a,b,r.left,r.top]});
const res={};
for(const t of ['blur','sharpen','smudge','dodge','burn','sponge','clone','heal','spot','liquify','brush','eraser','pencil','redeye']){
 await p.evaluate(t=>window.__meepic.selectTool(t),t);const before=await snap();const [a,b,l,tp]=await pos();
 if(t==='clone'){await p.keyboard.down('Alt');await p.mouse.click(l+a.x+200,tp+a.y+80);await p.keyboard.up('Alt')}
 await p.mouse.move(l+a.x,tp+a.y);await p.mouse.down();for(let i=1;i<=12;i++)await p.mouse.move(l+a.x+(b.x-a.x)*i/12,tp+a.y+(b.y-a.y)*i/12+Math.sin(i)*10);await p.mouse.up();await p.waitForTimeout(150);
 res[t]=(await snap())!==before}
console.log(JSON.stringify(res));console.log('errors',errs.slice(0,5));await b.close()})()
