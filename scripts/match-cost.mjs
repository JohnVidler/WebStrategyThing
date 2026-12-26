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
    // The 3D view draws in Pixi's context: reading one pixel of the finished frame waits for all of it.
    window.cost=(n=40)=>{ app.ticker.stop(); const gl=app.renderer.gl; const fin=()=>gl.readPixels(0,0,1,1,6408,5121,px); const out=[]; let cpu=0;
      for(let i=0;i<n+5;i++){ const t=performance.now(); r.frame(); app.renderer.render(app.stage); const c=performance.now(); fin(); if(i>=5){ out.push(performance.now()-t); cpu+=c-t; } }
      app.ticker.start(); out.sort((a,b)=>a-b); return 'median '+out[n>>1].toFixed(1)+' ms, 95% '+out[Math.floor(n*.95)].toFixed(1)+', cpu '+(cpu/n).toFixed(1); }; })()`);
  const run = async (name) => { await sleep(200); console.log(name.padEnd(34), await js('cost()')); };
  await run('start view');
  if (!Q) {
    await js(`(() => { const m=${r}.match, s=m.scene; s.__s=s.drawShadows; s.__r=s.repaint; m.__d=m.draw; })()`);
    const without = async (name, off, on) => { await js(`(() => { const m=${r}.match, s=m.scene; ${off} })()`); await run('  without ' + name); await js(`(() => { const m=${r}.match, s=m.scene; ${on} })()`); };
    await without('shadows', 's.drawShadows=()=>{}', 's.drawShadows=s.__s');
    await without('second picture', 's.repaint=()=>{}', 's.repaint=s.__r');
    await without('any 3D', 'm.draw=()=>{}', 'm.draw=m.__d');
    console.log('gl errors', await js(`(() => { const r=${r}, gl=r.app.renderer.gl; while (gl.getError()); r.frame(); const ours=gl.getError(); r.app.renderer.render(r.app.stage); return 'ours '+ours+', pixi '+gl.getError(); })()`));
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
