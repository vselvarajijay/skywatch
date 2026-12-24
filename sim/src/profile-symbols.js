// Pixel-sized glyphs shown against the elevation profile, all facing screen-right.
const airlinerProfile = new Path2D(
  'M-8.1 -0.7 L-8.6 -5.1 L-7 -5.1 L-4.5 -1.4 L3.4 -1.4 ' +
  'Q5.3 -1.4 6.7 -0.4 L8.2 0.2 Q9.3 0.9 7.6 1.3 ' +
  'L1.5 1.6 L-2.7 4.3 L-4 4.3 L-1.9 1.6 L-6.2 1.3 Q-7.8 1 -8.1 -0.7 Z'
);
const airlinerEndOn = new Path2D(
  'M-8.2 -0.9 L-1.8 0 Q-1.5 -1.6 -0.6 -1.7 L-0.4 -4.7 ' +
  'L0.4 -4.7 L0.6 -1.7 Q1.5 -1.6 1.8 0 L8.2 -0.9 L8.2 0.1 ' +
  'L2 1.2 Q1.4 3.3 0 3.3 Q-1.4 3.3 -2 1.2 L-8.2 0.1 Z'
);
const vehicleProfile = new Path2D(
  'M-6.2 -3.1 H1.5 V-1.8 H3.5 L5.9 0.5 V2.6 H-6.2 Z ' +
  'M-2.8 3 A1 1 0 1 1 -4.8 3 A1 1 0 1 1 -2.8 3 Z ' +
  'M4 3 A1 1 0 1 1 2 3 A1 1 0 1 1 4 3 Z'
);
const vehicleEndOn = new Path2D('M-3.4 -2.3 L-2.8 -3.6 H2.8 L3.4 -2.3 V3 H2 V3.8 H1 V3 H-1 V3.8 H-2 V3 H-3.4 Z');
const unidentifiedProfile = new Path2D('M0 -4.8 L4.8 0 0 4.8 -4.8 0 Z');
const helicopterProfile = new Path2D(
  'M-6 -5.4 H8 V-4.2 H1.8 V-3 H3.7 Q6.7 -2.4 7.3 .8 Q7.6 2.5 4.2 2.8 L.7 2.7 '+
  'Q-1.5 2.5 -2.7 .7 L-7 -.4 -8.6 -3.4 -7.2 -3.4 -6.1 -1.5 -2.2 -1.4 '+
  'Q-1.3 -3 .5 -3 V-4.2 H-6 Z M-1.3 3.4 H5.8 L5 4.4 H-1.3Z');
const helicopterEndOn = new Path2D(
  'M-7.8 -5.3 H7.8 V-4.2 H.7 V-3 Q3.6 -2.9 3.7 .6 Q3.6 2.7 1.7 2.9 '+
  'V3.9 H.7 V3 H-.7 V3.9 H-1.7 V2.9 Q-3.6 2.7 -3.7 .6 Q-3.6 -2.9 -.7 -3 V-4.2 H-7.8Z');

// The caller supplies the screen position, symbol scale, fill and outline.
function drawProfileSymbol(ctx, kind, bearing, yaw, family) {
  const sideways = Number.isFinite(bearing) ? Math.sin((bearing - yaw) * Math.PI / 180) : 0;
  const endOn = Math.abs(sideways) < 0.24;
  let shape;
  if (kind === 'unknown') shape = unidentifiedProfile;
  else if (kind === 'vehicle') shape = endOn ? vehicleEndOn : vehicleProfile;
  else if (family === 'rotor') shape = endOn ? helicopterEndOn : helicopterProfile;
  else shape = endOn ? airlinerEndOn : airlinerProfile;

  ctx.save();
  if (sideways < 0) ctx.scale(-1, 1);
  ctx.lineJoin = 'round';
  ctx.stroke(shape);
  ctx.fill(shape);
  ctx.restore();
}
