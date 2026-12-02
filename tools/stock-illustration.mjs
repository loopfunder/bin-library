// Each swatch is an independently enlarged inventory symbol. Its position on
// the sheet is alphabetical, and conveys no position inside a finished drawer.
const pickup = {tip:'Tweezers', pinch:'Side pinch', end:'End grip', scoop:'Scoop'};
const escapeXml = value => value.replace(/[&<>"]/g, c =>
  ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;'})[c]);

// Small line drawings for families of stock. Unusual parts are represented by
// their nominal rectangular envelope, with the dimensions in the swatch title.
function specimen(name, [sx, sy, sz]) {
  if (name === 'anvil') {
    return '<path d="M-14-4H13v4H6L3 3l4 2H-4l4-2-2-3h-3z"/>';
  }
  if (/^(socket|stud|insert)$/.test(name)) {
    return '<path d="M-7 2h4v-4l2-2h3l2 2v4h3v3H-7z"/>';
  }
  if (name === 'tee') {
    return '<path d="M-12-4h24v4H3v5h-6V0h-9z"/>';
  }
  if (/clip/.test(name)) {
    return '<path fill="none" d="m-7 1 10-5q5-2 7 1t-3 5L-5 6q-6 1-7-2-1-3 5-6l8-3"/>';
  }
  if (/nib|pointer|wedge/.test(name)) {
    return '<path d="m-12 3 4-7h5l16 6z"/><path fill="none" d="m-4-2 14 4"/>';
  }
  if (/pan$|ink pad|wrench pad/.test(name)) {
    return '<path d="m-12 0 16-4 8 3v4L-3 6l-9-3z"/><path fill="none" d="m-12 0 9 3 15-4"/>';
  }
  if (/comb|rake/.test(name)) {
    return '<path d="M-14 -5h28v3h-2v7h-2v-7H8v7H6v-7H4v7H2v-7H0v7h-2v-7h-2v7h-2v-7h-2v7h-2v-7h-4z"/>';
  }
  if (/spring/.test(name)) {
    return '<path fill="none" d="M12 0c0-8-24-8-24 0s20 8 20 0-16-5-16 0 12 5 12 0-7-2-7 0"/>';
  }
  if (/spool|bobbin|quill|core|pulley/.test(name)) {
    return '<path d="M-11-5h3v2H8v-2h3V5H8V3H-8v2h-3z"/><path fill="none" d="M-6-3l3 6m1-6 3 6m1-6 3 6"/>';
  }
  if (/wheel|ring|collar|ferrule|collet|deadeye|belt loop/.test(name)) {
    return '<ellipse rx="10" ry="5.5"/><ellipse rx="4.5" ry="2.6" fill="#f5f3e6"/>';
  }
  if (/needle|\bpin$/.test(name)) {
    return '<path d="M-14 4 11-4q4-1 3 1t-4 2z"/><path stroke="#f5f3e6" d="m10-2 2-.6"/>';
  }
  if (/frame|window/.test(name)) {
    return '<path fill-rule="evenodd" d="M-12-5h24V5h-24zM-8-3v6H8v-6z"/>';
  }
  if (/card|tag|label|banknote|shim|template|strip/.test(name)) {
    return '<path d="m-14 1 20-6 8 4-20 6z"/><path fill="none" d="m-5 1 9-3"/>';
  }
  if (/tube|axle|rail|spar|barrel|handle|setter|mandrel|peg|sleeve blank/.test(name)) {
    return '<path d="m-13 2 24-7 2 3-24 7z"/><ellipse cx="-12" cy="3.5" rx="1.8" ry="2" transform="rotate(-27 -12 3.5)"/>';
  }
  if (/chip|cap$|knob|bead|head$/.test(name)) {
    return '<path d="M-8-1v3c0 5 16 5 16 0v-3z"/><ellipse cy="-1" rx="8" ry="4"/>';
  }
  const scale = Math.min(20/(sx + sy*.5), 10/(sz + sy*.3));
  const x = +(sx*scale).toFixed(1), y = +(sy*scale*.5).toFixed(1);
  const rise = +(sy*scale*.3).toFixed(1), z = +(sz*scale).toFixed(1);
  return `<g transform="translate(${-(x+y)/2} ${(rise-z)/2})"><path d="M0 0l${y} ${-rise}h${x}v${z}l${-y} ${rise}H0z"/><path fill="none" d="M0 0h${x}l${y} ${-rise}m${-y} ${rise}v${z}"/></g>`;
}

// Original inventory pictograms for the metalwork series. Each symbol uses its
// own view of one loose part. All sheets use the same alphabetical list.
function metalSpecimen(name, size) {
  if (/washer|race$|seal$|tyre$|grommet|clutch disc|guarded blade/.test(name)) {
    return '<ellipse rx="12" ry="5.6"/><ellipse rx="5" ry="2.3" fill="#f5f3e6"/>';
  }
  if (/nut$/.test(name)) {
    return '<path d="m-10-2 6-4 10 1 5 4-5 6-12-1-4-3z"/><ellipse cx=".5" cy="-1.3" rx="3.7" ry="2.1" fill="#f5f3e6"/><path fill="none" d="m-9-2 5 3 10 .5 4-2"/>';
  }
  if (/bush$|sleeve$|bearing$|bushing|roller truck/.test(name)) {
    return '<path d="M-8-3c0-4 16-4 16 0v6c0 4-16 4-16 0z"/><ellipse cy="-3" rx="8" ry="3"/><ellipse cy="-3" rx="3" ry="1.4" fill="#f5f3e6"/>';
  }
  if (/bolt$|stud$|screw$|skin pin|grease fitting/.test(name)) {
    return '<path d="m-12 0 2-4 4-1 3 4 13-3 2 3-15 4-3 3-4-2z"/><path fill="none" d="m3-2 2 3m1-4 2 3m1-4 2 3"/>';
  }
  if (/centre body|guide cone|centring cone|thread plug/.test(name)) {
    return '<path d="m-14 2 6-4 9-1 2-2 10 2-8 6-4-2-12 3z"/><path fill="none" d="m1-3 3 6"/>';
  }
  if (/gear$|pinion$|thumbwheel/.test(name)) {
    return '<path d="m-10-3 3 1 2-3 3 1 3-2 3 2 4-1 1 3 3 1-2 3-4 0-2 3-4-1-3 1-2-2-4-1z"/><ellipse cy=".5" rx="3.2" ry="2" fill="#f5f3e6"/>';
  }
  if (/bracket|fork$|yoke$|keeper$/.test(name)) {
    return '<path d="m-12-4 4-1 2 7 14-3 0-5 4-1 0 10-19 4z"/><circle cx="-8.5" cy="-1" r="1.1"/>';
  }
  if (/link$|lever$|throwbar|clamp stud/.test(name)) {
    return '<path d="M-12 1 7-5q7-1 6 3L-7 5q-7 2-5-4z"/><circle cx="-8" cy="3" r="1.3" fill="#f5f3e6"/><circle cx="9" cy="-2.5" r="1.4" fill="#f5f3e6"/>';
  }
  if (/spring$/.test(name) && !/leaf/.test(name)) {
    return '<path fill="none" d="m-14 3 3-1q-2-7 1-7t5 7q-1 3-3 1t1-7q2-4 5 4t-2 2q-1-3 2-7t5 4q1 4-2 3t1-7q3-4 5 3l5-1"/>';
  }
  if (/jaw|abrasive block|bearing block|angle block/.test(name)) {
    return '<path d="m-12-1 14-4 10 3v5L-2 6l-10-3z"/><path fill="none" d="m-12-1 10 3 14-4m-14 4v4m-4-7 4 2m0-4 4 2m1-3 4 1"/>';
  }
  if (/plate|flap$|dial face|pad$|coupon|blade heel/.test(name)) {
    return '<path d="m-14 2 16-7 12 4-17 7z"/><path fill="none" d="m-13 3 10 4 17-7"/><circle cx="-8" cy="2" r=".9"/><circle cx="8" cy="-1" r=".9"/>';
  }
  if (/shaft$|roller$|rod$|plunger|arbor$|clapper axle/.test(name)) {
    return '<path d="m-12 1 22-6 3 2v3l-22 6-4-2z"/><path fill="none" d="m-12 1 4 2 20-6m-20 6v3"/>';
  }
  if (/wheel|pulley|spool|button$|hub$/.test(name)) {
    return '<path d="M-10-2c1-6 21-6 21 0v3c-2 6-21 6-21 0z"/><ellipse cy="-2" rx="10" ry="4"/><ellipse cy="-2" rx="2.6" ry="1.2" fill="#f5f3e6"/>';
  }
  return specimen(name,size);
}

export function stockIllustration({id, title, bays}) {
  const draw = /^b[0-9]{3}$/.test(id) && id >= 'b067' ? metalSpecimen : specimen;
  const inventory = bays.toSorted((a,b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
  const lineHeight = 106 / inventory.length;
  const rows = inventory.map(({name, size, pack, mode}, i) => {
    const quantity = pack.reduce((a,b) => a*b, 1);
    const midpoint = +(30 + (i+.5)*lineHeight).toFixed(1);
    const safeName = escapeXml(name);
    const label = pickup[mode];
    return `<g transform="translate(0 ${midpoint})"><title>${safeName} · ${size.join(' × ')} mm nominal · ${quantity} pieces · ${label}</title>
<g transform="translate(23 0)" stroke="#355548" fill="#b2c8a2" stroke-linejoin="round" stroke-linecap="round">${draw(name, size)}</g>
<text x="44" y="3.5">${safeName}</text><text x="155" y="3.5" text-anchor="end">×${quantity}</text><text x="166" y="3.5" font-size="9.4">${label}</text></g>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="220" height="140" viewBox="0 0 220 140" role="img">
<title>${escapeXml(title)} · stock inventory</title><desc>Named contents with total quantity and pickup method. Each symbol is enlarged separately.</desc>
<rect width="220" height="140" fill="#f5f3e6"/><path d="M6 27h208" stroke="#899584"/>
<g fill="#243e34" font-family="sans-serif" font-size="10.5"><g font-size="9" font-weight="bold">
<text x="8" y="18">${escapeXml(id.toUpperCase())}</text><text x="44" y="18">CONTENTS</text><text x="155" y="18" text-anchor="end">QTY</text><text x="166" y="18">PICKUP</text></g>
${rows.join('\n')}</g></svg>\n`;
}
