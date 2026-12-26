// Whole-frame cost in the views a player has, graphics card included (each frame is waited for):
//   BROWSER=firefox node scripts/match-shots.mjs OUT_DIR scripts/match-cost.mjs     (Q="&oldgfx" for the flat art)

const Q = process.env.Q ?? '';
export default async function ({ match, js, look, sleep, size, dev }) {
  await size(1512, 860, 2);
  await match('great-plains', Q);
  await sleep(9000);
  const r = 'game.internals.renderer';
  console.log('gpu', await js(`(() => { const gl=${r}.app.renderer.gl; const x=gl.getExtension('WEBGL_debug_renderer_info'); return gl.getParameter(x?x.UNMASKED_RENDERER_WEBGL:gl.RENDERER)+' | '+navigator.userAgent.slice(-14); })()`));
  await js(`(() => { const r=${r}; const app=r.app; const px=new Uint8Array(4);
    window.cost=(n=40)=>{ app.ticker.stop(); const gl=app.renderer.gl, sg=r.match?.scene.gl; const fin=()=>{ if(sg) sg.readPixels(0,0,1,1,6408,5121,px); gl.readPixels(0,0,1,1,6408,5121,px); }; const out=[]; let cpu=0;
      for(let i=0;i<n+5;i++){ const t=performance.now(); r.frame(); app.renderer.render(app.stage); const c=performance.now(); fin(); if(i>=5){ out.push(performance.now()-t); cpu+=c-t; } }
      app.ticker.start(); out.sort((a,b)=>a-b); return 'median '+out[n>>1].toFixed(1)+' ms, 95% '+out[Math.floor(n*.95)].toFixed(1)+', cpu '+(cpu/n).toFixed(1); }; })()`);
  const run = async (name) => { await sleep(200); console.log(name.padEnd(34), await js('cost()')); };
  await run('start view');
  if (!Q) {
    await js(`(() => { const m=${r}.match, s=m.scene; m.__u=m.upload; s.__p=s.paint; s.__s=s.drawShadows; s.__r=s.repaint; })()`);
    const without = async (name, off, on) => { await js(`(() => { const m=${r}.match, s=m.scene; ${off} })()`); await run('  without ' + name); await js(`(() => { const m=${r}.match, s=m.scene; ${on} })()`); };
    await without('upload', 'm.upload=()=>{}', 'm.upload=m.__u');
    await without('shadows', 's.drawShadows=()=>{}', 's.drawShadows=s.__s');
    await without('second picture', 's.repaint=()=>{}', 's.repaint=s.__r');
    await without('any 3D', 's.paint=()=>{};s.drawShadows=()=>{};m.upload=()=>{}', 's.paint=s.__p;s.drawShadows=s.__s;m.upload=m.__u');
  }
  const [x, y] = await js(`[${r}.camX, ${r}.camY]`);
  for (const z of [64, 24, 8]) { await look(x, y, z); await sleep(400); await run('zoom ' + z); }
  await size(2560, 1300, 1); await sleep(600); await look(x, y, 28); await run('2560 wide, start zoom');
  const me = await js('game.internals.state.myId');
  await dev({ kind: 'fog', on: false });
  for (let s = 0; s < 2; s++) for (const [i, t] of ['Scout','Tank','Harvester','Walker','Hawk','Rocket Truck','Flamer','Lancer'].entries()) await dev({ kind: 'spawn', owner: s ? 0 : me, template: t, x: 50 + (i % 4) * 8, y: 60 + s * 9 + (i >> 2) * 3, count: 14 });
  await size(1512, 860, 2); await sleep(800);
  await look(64, 66, 24); await sleep(1500); await run('battle, zoom 24');
  await look(64, 66, 40); await sleep(500); await run('battle, zoom 40');
}
