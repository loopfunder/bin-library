import {handle,project} from './workshop-state.js';
import {ID} from './geometry.js';

// Coordinates are stable across viewports: the centre of the first drawer cell is (.5,.5).
export function watchPresence(draw,load=()=>import('https://loopfunder.com/js/world-presence.js')) {
  let api, generation=0, enabled=false, point={x:.5,y:.5,slot:'b001'}, last=-Infinity, timer;
  function send() {
    clearTimeout(timer);
    if (!api || !enabled) return;
    const delay = 200 - (performance.now()-last);
    if (delay>0) { timer=setTimeout(send,Math.ceil(delay)); return; }
    last=performance.now();
    try { api.move(point); } catch {}
  }
  return {
    async enable(next) {
      if (enabled===next) return;
      enabled=next;
      const turn=++generation;
      clearTimeout(timer);
      try { api?.leave(); } catch {}
      api=null;
      draw([],null);
      if (!next) return;
      try {
        const module=await load();
        if (turn!==generation) return;
        const session=module.createPresence?.() ?? module;
        api=session;
        await session.join(project,{initialPoint:point,onChange(state) {
          if (turn!==generation) return;
          if (!state?.enabled || !Array.isArray(state.visitors)) { draw([],null); return; }
          const peers=state.visitors.slice(0,51).filter(v=>v && v.key!==state.selfKey && Number.isFinite(v.x) && Number.isFinite(v.y)).slice(0,50)
            .map(v=>{
              const name=handle(v.handle);
              // Unlike a reservation name, a bare presence handle comes from a verified session.
              const label=/^[a-z0-9]/i.test(name) ? '@'+name : name || 'a visitor';
              return {x:Math.max(0,Math.min(6,v.x)),y:Math.max(0,v.y),label};
            });
          draw(peers,Number.isSafeInteger(state.count) && state.count>=0 ? state.count : peers.length);
        }});
        if (turn===generation) send();
      } catch { if (turn===generation) { api=null;draw([],null); } }
    },
    focus(id) {
      if (!ID.test(id)) return;
      const n=Number(id.slice(1))-1;
      point={x:n%6+.5,y:Math.floor(n/6)+.5,slot:id};
      send();
    }
  };
}
