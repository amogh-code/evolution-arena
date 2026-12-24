/* A name read off the body, the way naturalists did it: how many feet it uses, then what stands out. */
const FEET = ['Apus', 'Monopus', 'Bipes', 'Tripus', 'Quadrupes', 'Pentapus', 'Hexapus', 'Heptapus', 'Octopes', 'Enneapus', 'Decapus'];
export function latin(body, feet) {
  const p = body.parts, trunk = p.filter((q) => q.block === 0), legs = p.filter((q) => q.block && q.side);
  const L = trunk.reduce((a, q) => a + q.L, 0), leg = Math.max(0, ...legs.map((q) => q.L)), thick = trunk[0].ra / (L || 1);
  let what = 'vulgaris';
  if (!legs.length) what = 'vermiformis';
  else if (body.size.height > body.size.length * 1.15) what = 'erectus';
  else if (leg > L * 1.1) what = 'longicrus';
  else if (trunk.length > 2) what = 'segmentatus';
  else if (thick > 0.42) what = 'crassus';
  else if (thick < 0.16) what = 'gracilis';
  else if (leg < L * 0.4) what = 'brevicrus';
  return `${FEET[Math.min(10, feet)] || 'Myriapus'} ${what}`;
}
