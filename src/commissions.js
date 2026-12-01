const desk = 'https://loopfunder.com/help-build/bin-library';

function element(tag,text,css) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (css) node.className = css;
  return node;
}

export const claimUrl = id => desk+'?claim='+encodeURIComponent(id);

export function renderOpenSlots(slots,filter,list,count) {
  function display() {
    const shown = slots.filter(slot=>filter.value === 'all' || slot.detail.tier === filter.value);
    count.textContent = shown.length+' open '+(shown.length === 1 ? 'slot' : 'slots');
    list.replaceChildren(...shown.map(({id,title,detail})=>{
      const card = element('article',null,'commission');
      const image = element('img');
      image.src = detail.preview;
      image.alt = 'Suggested pocket layout for '+title;
      image.width = 220;
      image.height = 140;
      image.loading = 'lazy';
      const body = element('div',null,'card-body');
      const effort = detail.effort;
      const heading = element('h3',title.replace(/ drawer slot$/,''));
      const req = element('details');
      const needs = element('ul');
      needs.append(...detail.needs.map(line=>element('li',line)));
      req.append(element('summary','Design requirements'),needs,element('p',effort.why));
      const link = element('a','Claim this spot');
      link.href = claimUrl(id);
      body.append(element('span',id+' · '+detail.tier,'tag'),heading,element('p',detail.summary),
        element('span',effort.minutes+' min · '+effort.model+' effort','dimensions'),req,link,element('p','How it works · Reserve this slot on the board and give its brief to your agent.'));
      card.append(image,body);
      return card;
    }));
  }
  filter.onchange = display;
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
