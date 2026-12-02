const desk = 'https://loopfunder.com/help-build/bin-library';

function element(tag,text,css) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (css) node.className = css;
  return node;
}

export function fullBrief(text) {
  const details = element('details');
  details.append(element('summary','Read the full design brief'),element('p',text));
  return details;
}

export const claimUrl = id => desk+'?claim='+encodeURIComponent(id);

export const previewLabel = (id,title) =>
  (id > 'b033' ? 'Stock inventory and pickup methods for ' : 'Commissioned footprint for ') + title;

export function renderOpenSlots(slots,filter,list,count,toggle,viewport) {
  function display() {
    const shown = slots.filter(slot=>filter.value === 'all' || slot.detail.tier === filter.value);
    const available = shown.filter(slot=>slot.state === 'open').length;
    const awaiting = shown.filter(slot=>slot.state === 'unlisted').length;
    const unknown = shown.filter(slot=>slot.state === 'unknown').length;
    const counts = [available+' open',awaiting+' awaiting desk listing',shown.length-available-awaiting-unknown+' unavailable'];
    if (unknown) counts.push(unknown+' availability unknown');
    count.textContent=counts.join(' · ');
    toggle.hidden = !viewport.matches || shown.length <= 6;
    const expanded = toggle.dataset.expanded === 'true';
    toggle.setAttribute('aria-expanded',String(expanded));
    toggle.textContent = expanded ? 'Show fewer briefs' : 'Show all '+shown.length+' briefs';
    const visible = toggle.hidden || expanded ? shown : shown.slice(0,6);
    const previous=new Map([...list.children].map(card=>[card.dataset.id,card]));
    const visibleIds=new Set(visible.map(slot=>slot.id));
    for (const [id,card] of previous) if (!visibleIds.has(id)) card.remove();
    visible.forEach(({id,title,detail,state,brief}, index)=>{
      const key=JSON.stringify([title,detail,brief]);
      let card=previous.get(id);
      if (!card || card.dataset.source!==key) {
        const old=card;
        card=element('article',null,'commission');
        card.dataset.id=id;
        card.dataset.source=key;
        const image=element('img');
        image.src=detail.preview; image.alt=previewLabel(id,title);
        image.width=220;image.height=140;image.loading='lazy';
        const body=element('div',null,'card-body'), req=element('details'), needs=element('ul');
        needs.append(...detail.needs.map(line=>element('li',line)));
        req.append(element('summary','Design requirements'),needs,element('p',detail.effort.why));
        const effort=detail.effort;
        body.append(element('span',id+' · '+detail.tier,'tag'),element('h3',title.replace(/ drawer slot$/,'')),element('p',detail.summary),
          element('span',effort.minutes+' min · '+effort.model+' effort','dimensions'),req,element('div',null,'desk-action'));
        if (brief) body.append(fullBrief(brief));
        card.append(image,body);
        old?.remove();
      }
      const body=card.children[1];
      if (card.dataset.state!==state || !body.children[5].children.length) {
        card.dataset.state=state;
        const action=body.children[5];
        const focused=document.activeElement && action.contains(document.activeElement);
        if (state==='open') {
          const link=element('a','Claim this spot');
          link.href=claimUrl(id);
          action.replaceChildren(link,element('p','Reserve this slot on the board and give its brief to your agent.'));
        } else {
          const text=state==='unlisted' ? 'Awaiting desk listing' : state==='unknown' ? 'Desk availability unknown' : 'Unavailable on the desk';
          action.replaceChildren(element('strong',text));
        }
        if (focused) (action.querySelector('a') || body.querySelector('details:last-child summary') || body.querySelector('summary'))?.focus();
      }
      if (list.children[index]!==card) list.insertBefore(card,list.children[index] ?? null);
    });
  }
  toggle.onclick = ()=>{
    toggle.dataset.expanded = String(toggle.dataset.expanded !== 'true');
    display();
  };
  filter.onchange = ()=>{
    toggle.dataset.expanded = 'false';
    display();
  };
  viewport.onchange = display;
  display();
}

export function layoutNote(bin) {
  const byArea = bin.pockets.toSorted((a,b)=>b.width*b.length-a.width*a.length);
  const wide = byArea[0];
  if (byArea.length === 1) {
    const shape = wide.radius === 0 ? 'square corners' : 'a '+wide.radius/10+' mm corner radius';
    return `The uninterrupted ${wide.width/10} × ${wide.length/10} mm opening has ${shape} and a ${wide.depth/10} mm drop to the floor.`;
  }
  const depths = bin.pockets.map(p=>p.depth/10);
  const small = byArea.at(-1);
  const ratio = (wide.width*wide.length/(small.width*small.length)).toFixed(1);
  return `The largest bay spans ${wide.width/10} × ${wide.length/10} mm, ${ratio} times the smallest bay’s bounding area. Pocket floors sit ${Math.min(...depths)} to ${Math.max(...depths)} mm below the rim.`;
}
