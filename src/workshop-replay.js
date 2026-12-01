import {deskUrl,json,project,replayPlan} from './workshop-state.js';

export function mountReplay(world,draw,mode,reduced) {
  const el=id=>document.getElementById(id);
  const scrub=el('scrub'), play=el('play');
  let active=false, historyRequest, plan, frameId, playing=false, position=0, elapsed=0, stamp=0, partial=false;
  let timeline;
  function pause() {
    playing=false;
    cancelAnimationFrame(frameId);
    play.textContent=plan && position===plan.steps.length ? 'Play again' : 'Play';
  }
  function seek(value) {
    position=value;
    const frame=plan.frame(position);
    const step=plan.steps[position-1];
    const count=frame.end ? world.pieces().length : frame.pieces.length+frame.historical.size;
    const date=step?.date ? new Date(step.date).toLocaleDateString(undefined,{timeZone:'UTC',year:'numeric',month:'short',day:'numeric'})+' UTC' : 'Date unrecorded';
    const action=step ? [step.id,step.remove?'removed':step.handle?'placed by '+step.handle:'placed',date].join(' · ') : 'Before the first placement';
    const label=[action,count+(count===1?' bin':' bins'),frame.end?'Present drawer':'',partial?'Partial history':''].filter(Boolean).join(' · ');
    el('replay-status').textContent=label;
    scrub.value=position;
    scrub.setAttribute('aria-valuetext',label);
    draw(frame);
  }
  function tick(now) {
    if (!playing) return;
    elapsed+=(now-stamp)*Number(el('speed').value);
    stamp=now;
    const next=Math.min(plan.steps.length,Math.floor(elapsed*plan.steps.length/plan.duration));
    if (next!==position) seek(next);
    if (next===plan.steps.length) pause();
    else frameId=requestAnimationFrame(tick);
  }
  function start() {
    if (!plan?.steps.length) return;
    if (position===plan.steps.length) seek(0);
    elapsed=position*plan.duration/plan.steps.length;
    playing=true;
    stamp=performance.now();
    play.textContent='Pause';
    frameId=requestAnimationFrame(tick);
  }
  function prepare() {
    if (!active || timeline===undefined || !world.ready) return;
    if (plan) {
      if (position===plan.steps.length) seek(position);
      return;
    }
    partial=Boolean(timeline?.truncated);
    plan=replayPlan(world,timeline?.items);
    scrub.max=plan.steps.length;
    scrub.disabled=play.disabled=!plan.steps.length;
    seek(0);
    pause();
    if (!reduced.matches && !document.hidden) start();
  }
  function sync(focus=false) {
    const next=new URL(location.href).searchParams.get('replay')==='1';
    if (next===active) return;
    active=next;
    pause();
    plan=null;
    position=0;
    el('replay-panel').hidden=!active;
    el('replay-link').hidden=el('people').hidden=active;
    mode(active);
    if (focus) el(active?'back-live':'replay-link').focus();
    if (!active) return;
    play.disabled=scrub.disabled=true;
    el('replay-status').textContent='Opening history…';
    draw({pieces:[],historical:new Map(),end:false});
    historyRequest ??= json(deskUrl('timeline')).then(data=>data.project===project && Array.isArray(data.items)?data:null).catch(()=>null);
    historyRequest.then(data=>{timeline=data;prepare();});
  }
  function navigate(next) {
    const url=new URL(location.href);
    if (next) url.searchParams.set('replay','1');
    else url.searchParams.delete('replay');
    history.pushState(null,'',url);
    sync(true);
  }
  el('replay-link').onclick=event=>{
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();navigate(true);
  };
  el('back-live').onclick=()=>navigate(false);
  play.onclick=()=>playing?pause():start();
  scrub.oninput=()=>{seek(scrub.valueAsNumber);pause();};
  window.addEventListener('popstate',()=>sync());
  document.addEventListener('visibilitychange',()=>{if (document.hidden && active) pause();});
  reduced.addEventListener('change',()=>{if (reduced.matches) pause();});
  return {sync,prepare,get active(){return active;}};
}
