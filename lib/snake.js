// The Los Danados snake, drawn with canvas paths.
const CYAN = '#16d3ea';
const TEAL = '#1789a8';
const NAVY = '#04182a';

function shape(context, color, points, outline = 0) {
  context.beginPath();
  points.forEach((p, i) => {
    if (p.length === 2) context[i ? 'lineTo' : 'moveTo'](...p);
    else context.quadraticCurveTo(...p);
  });
  context.closePath();
  if (outline) {
    context.strokeStyle = NAVY;
    context.lineWidth = outline;
    context.lineJoin = 'round';
    context.stroke();
  }
  context.fillStyle = color;
  context.fill();
}

function dot(context, x, y, radius, color) {
  context.beginPath();
  context.arc(x, y, radius, 0, Math.PI * 2);
  context.fillStyle = color;
  context.fill();
}

// Evenly spaced points along the trail, so the body looks the same at any frame rate.
function resample(body, step) {
  const out = [body[0]];
  let carry = 0;
  for (let i = 1; i < body.length; i++) {
    const [a, b] = [body[i - 1], body[i]];
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    for (let d = step - carry; d <= length; d += step) {
      out.push({ x: a.x + ((b.x - a.x) * d) / length, y: a.y + ((b.y - a.y) * d) / length });
    }
    carry = (carry + length) % step;
  }
  return out;
}

function drawBody(context, body) {
  const points = resample(body, 4);
  const radius = (i) => 14 * Math.min(1, 0.25 + ((points.length - 1 - i) / points.length) * 1.6);
  const normal = (i) => {
    const [a, b] = [points[Math.max(i - 1, 0)], points[Math.min(i + 1, points.length - 1)]];
    const length = Math.hypot(a.x - b.x, a.y - b.y) || 1;
    const n = { x: -(a.y - b.y) / length, y: (a.x - b.x) / length };
    // The back is the side facing up.
    return n.y > 0 ? { x: -n.x, y: -n.y } : n;
  };

  // Spikes along the back.
  for (let i = points.length - 5; i > 5; i -= 6) {
    const [p, n, r] = [points[i], normal(i), radius(i)];
    const back = points[i + 4] ?? p;
    shape(context, CYAN, [[p.x + n.x * r * 0.5, p.y + n.y * r * 0.5], [back.x + n.x * (r + 9), back.y + n.y * (r + 9)], [back.x, back.y]], 4);
  }
  for (let i = points.length - 1; i >= 0; i--) dot(context, points[i].x, points[i].y, radius(i) + 3.5, NAVY);
  for (let i = points.length - 1; i >= 0; i--) dot(context, points[i].x, points[i].y, radius(i), CYAN);
  // Darker belly with pale plates.
  for (let i = points.length - 1; i >= 0; i--) {
    const [p, n, r] = [points[i], normal(i), radius(i)];
    dot(context, p.x - n.x * r * 0.4, p.y - n.y * r * 0.4, r * 0.55, TEAL);
    if (i % 4 === 2) dot(context, p.x - n.x * r * 0.55, p.y - n.y * r * 0.55, r * 0.22, '#bdf3fb');
  }
}

// Head facing right, centred on (0, 0).
function drawHead(context, biting) {
  const gape = biting ? 4 : 0;
  // Forked tongue.
  shape(context, '#e63950', [[8, 7], [34, 9], [44, 4], [38, 11], [45, 16], [32, 13], [8, 11]]);
  // Lower jaw.
  shape(context, CYAN, [[-12, 6], [6, 12, 30, 16 + gape], [16, 27 + gape, -4, 22], [-18, 16, -18, 6]], 5);
  // Mouth.
  shape(context, NAVY, [[-6, 3], [34, -2], [28, 16 + gape], [6, 12]]);
  // Skull and snout.
  shape(context, CYAN, [[-18, 8], [-24, -12, -6, -20], [10, -26, 20, -14], [36, -14, 37, -3], [36, 3, 28, 2], [8, 2, -2, 8]], 5);
  // Spikes behind the head.
  shape(context, TEAL, [[-16, -8], [-34, -16], [-20, -1], [-32, 3], [-17, 7]], 4);
  // Fangs.
  shape(context, '#fff', [[18, 2], [26, 1], [23, 14]]);
  shape(context, '#fff', [[28, 1], [33, 0], [31, 8]]);
  shape(context, '#fff', [[17, 15 + gape], [23, 15 + gape], [19, 8 + gape]]);
  // Angry eye under a heavy brow.
  shape(context, '#fff', [[0, -9], [15, -8], [11, -3, 4, -4]]);
  dot(context, 9, -6.5, 2.2, NAVY);
  shape(context, NAVY, [[-4, -15], [18, -8], [16, -5], [-4, -10]]);
  dot(context, 31, -7, 1.6, NAVY);
  // Santa hat.
  shape(context, '#d62828', [[-18, -18], [-12, -46, 8, -36], [16, -20], [-2, -24], [-14, -34, -24, -18], [-31, -20]], 4);
  shape(context, '#fff', [[-20, -19], [-4, -27, 14, -19], [12, -13], [-4, -20, -18, -12]], 3);
  dot(context, -28, -22, 6, NAVY);
  dot(context, -28, -22, 4.5, '#fff');
}

export const SIZE = 0.5;

// body: trail points, head first. heading: { dx, dy }.
export function drawSnake(context, body, heading, biting = false) {
  // Draw at SIZE: shrink the canvas and stretch the positions to match.
  const points = body.map((p) => ({ x: p.x / SIZE, y: p.y / SIZE }));
  const head = points[0];
  context.save();
  context.scale(SIZE, SIZE);
  if (points.length > 1) drawBody(context, points);
  context.save();
  context.translate(head.x, head.y);
  context.rotate(Math.atan2(heading.dy, heading.dx || (heading.dy ? 0 : 1)));
  if (heading.dx < -0.01) context.scale(1, -1); // keeps the hat on top when going left
  context.scale(1.25, 1.25);
  drawHead(context, biting);
  context.restore();
  context.restore();
}
