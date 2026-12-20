export function circle(ctx, x, y, r, fill) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
}

export function star(ctx, x, y, r) {
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (Math.PI * i) / 4,
      d = i % 2 === 0 ? r : r * 0.25;
    ctx.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d);
  }
  ctx.closePath();
  ctx.fill();
}

export function layer(width, height, scale = 2) {
  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);
  return ctx;
}

const TAU = Math.PI * 2;

function paintShell({ hue, shade }, small) {
  // Use a small, fixed set of light levels so the markings survive a broadcast resize.
  const ctx = layer(112, 112, small ? 0.5 : 2);
  ctx.translate(56, 55);
  const sun = hue > 30 && hue < 190;
  const value = (sun ? 53 : hue > 205 && hue < 290 ? 63 : 56) + shade - 2;
  const saturation = (sun ? 56 : 72) + shade * 1.6;
  const tone = (s, l) => 'hsl(' + hue + ' ' + s + '% ' + l + '%)';
  circle(ctx, 0, 3, 49, '#0c1733ca');
  circle(ctx, 0, 0, 47, tone(saturation - 15, value - 24));
  circle(ctx, 0, -3, 44, tone(saturation, value - 7));
  circle(ctx, -2, -7, 39.5, tone(saturation, value + 3));
  ctx.beginPath();
  ctx.arc(0, 0, 46, -Math.PI * 0.98, Math.PI * 0.02);
  ctx.strokeStyle = '#fff7cdcf';
  ctx.lineWidth = 2.8;
  ctx.stroke();
  ctx.fillStyle = '#fff9e7';
  ctx.fillRect(-28, -29, 10, 8);
  ctx.fillRect(-19, -35, 11, 7);
  ctx.fillRect(-34, -21, 6, 6);
  return ctx.canvas;
}

function motif(pattern) {
  const c = layer(112, 112);
  c.translate(56, 56);
  c.lineCap = 'round';
  c.lineJoin = 'round';
  c.lineWidth = 6;
  c.fillStyle = c.strokeStyle = '#fff9e9';
  if (pattern === 0) {
    star(c, 0, 0, 26);
  } else if (pattern === 1) {
    for (let i = 0; i < 3; i++) {
      circle(c, 0, -15, 7, '#fff9e9');
      c.rotate(TAU / 3);
    }
  } else if (pattern === 2) {
    c.rotate(Math.PI / 4);
    c.fillRect(-14, -14, 28, 28);
  } else if (pattern === 3) {
    for (let i = 0; i < 3; i++) {
      c.beginPath();
      c.moveTo(0, -21);
      c.lineTo(0, 21);
      c.stroke();
      c.rotate(Math.PI / 3);
    }
  } else if (pattern === 4) {
    c.beginPath();
    c.moveTo(-18, -9);
    c.lineTo(0, 11);
    c.lineTo(18, -9);
    c.lineWidth = 10;
    c.stroke();
  } else if (pattern === 5) {
    c.rotate(0.5);
    c.fillRect(-14, -16, 9, 32);
    c.fillRect(5, -16, 9, 32);
  } else if (pattern === 6) {
    c.beginPath();
    c.moveTo(0, 20);
    c.bezierCurveTo(-42, -7, -14, -28, 0, -12);
    c.bezierCurveTo(14, -28, 42, -7, 0, 20);
    c.fill();
  } else {
    c.beginPath();
    c.arc(0, 0, 16, 0, TAU);
    c.lineWidth = 8;
    c.stroke();
  }
  return c.canvas;
}

export class Ornaments {
  constructor() {
    this.bands = Array.from({ length: 8 }, (_, i) => motif(i));
    this.normal = new Map();
    this.small = new Map();
  }

  draw(ctx, b, person) {
    const { x, y, r } = b;
    const { pattern, key } = person;
    const small = r < 18;
    const images = small ? this.small : this.normal;
    let shell = images.get(key);
    if (!shell) {
      if (images.size >= (small ? 384 : 32)) images.delete(images.keys().next().value);
      shell = paintShell(person, small);
      images.set(key, shell);
    }
    const w = (r * 112) / 47;
    ctx.drawImage(shell, x - w / 2, y - w / 2, w, w);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(b.angle);
    ctx.drawImage(this.bands[pattern], -w / 2, -w / 2, w, w);
    ctx.restore();
  }
}
