import { W, H, FINISH, gate, stages, millAngle } from './course.mjs';
import { STEP } from './physics.mjs';
import { circle, layer } from './ornament.mjs';

export const MAIN = 840;
export const SCALE = MAIN / W;
export const VIEW = H / SCALE;
const width = W - MAIN;
const top = 33;
const scale = (H - top - 12) / FINISH;
const mapX = (x) => MAIN + width / 2 + (x - W / 2) * scale;
const mapY = (y) => top + y * scale;
export const mapPoint = (x, y) => [mapX(x), mapY(y)];
const tau = Math.PI * 2;

function overview(course) {
  const c = layer(width, H);
  c.translate(-MAIN, 0);
  c.fillStyle = '#0c1429';
  c.fillRect(MAIN, 0, width, H);
  c.fillStyle = '#303a4e';
  c.fillRect(MAIN + 1, 0, 2, H);
  c.textAlign = 'center';
  c.font = '700 15px Galmuri, Pretendard, sans-serif';
  c.fillStyle = '#d8eaf8';
  c.fillText('전체 코스', MAIN + width / 2, 21);
  c.save();
  c.translate(mapX(0), top);
  c.scale(scale, scale);
  for (const [i, s] of stages.entries()) {
    const h = (stages[i + 1]?.y ?? FINISH) - s.y;
    c.fillStyle = i % 2 ? '#172841' : '#182338';
    c.fillRect(0, s.y, W, h);
    c.fillStyle = '#35415a';
    c.fillRect(0, s.y, 14, h);
    c.fillRect(W - 14, s.y, 14, h);
    c.fillStyle = '#687d9c';
    c.fillRect(0, s.y, W, 10);
    c.fillStyle = '#d1dbeb';
    c.font = '800 120px Pretendard, sans-serif';
    c.textAlign = 'left';
    c.fillText(String(i + 1), 35, s.y + 121);
  }
  c.strokeStyle = '#ddedff99';
  c.lineWidth = 13;
  c.lineCap = 'round';
  for (const track of course.tracks) {
    c.beginPath();
    for (const [x, y] of track.points) c.lineTo(x, y);
    c.stroke();
  }
  for (const p of course.pegs) circle(c, p.x, p.y, p.r + 2, p.bell ? '#ffb657' : '#dceaff89');
  for (let i = 0; i < 9; i++) {
    c.fillStyle = i % 2 ? '#fdedcc' : '#172338';
    c.fillRect(273 + 47 * i, FINISH - 14, 47, 34);
  }
  c.restore();
  return c.canvas;
}

export class RaceMap {
  draw(c, field, view, appearances, labels, selected, camera) {
    if (this.course !== field.course) {
      this.course = field.course;
      this.image = overview(this.course);
    }
    c.drawImage(this.image, MAIN, 0, width, H);
    const y = mapY(view),
      zoom = camera.zoom;
    const h = Math.min(H - y - 2, (VIEW * scale) / zoom);
    const x0 = mapX(camera.x),
      w = (W * scale) / zoom;
    c.fillStyle = '#e7f5ff1d';
    c.fillRect(x0, y, w, h);
    c.strokeStyle = '#e1edff';
    c.lineWidth = 1.5;
    c.strokeRect(x0, y, w, h);
    for (const m of this.course.mills) {
      const phi = millAngle(m, field.tick * STEP);
      c.strokeStyle = '#ffc985c7';
      c.beginPath();
      for (let i = 0; i < m.blades; i++) {
        const a = phi + (tau * i) / m.blades;
        c.moveTo(...mapPoint(m.x, m.y));
        c.lineTo(...mapPoint(m.x + Math.cos(a) * m.r, m.y + Math.sin(a) * m.r));
      }
      c.stroke();
    }
    for (const s of field.slides) circle(c, ...mapPoint(s.x, s.y), s.r * scale, '#ffd368');
    if (!field.openAt || field.tick < field.openAt) {
      c.fillStyle = '#ff6745';
      c.fillRect(mapX(gate.x), mapY(gate.y), (gate.x2 - gate.x) * scale, 2);
    }
    const following = camera.lock;
    for (const b of field.balls) {
      const x = mapX(b.x),
        pos = mapY(b.y);
      const name = labels[b.token],
        tint = appearances.get(name);
      const hit = following ? b === following : selected === name;
      const r = hit ? 3.7 : b.r > 8 ? 2.45 : 1.65;
      circle(c, x, pos, r + 0.83, hit ? '#fff4cc' : '#09152b');
      circle(c, x, pos, r, 'hsl(' + tint.hue + ' 92% 66%)');
    }
    const subject = following ?? camera.leader;
    if (subject) {
      c.beginPath();
      c.arc(mapX(subject.x), mapY(subject.y), 5.6, 0, tau);
      c.strokeStyle = '#070d20';
      c.lineWidth = 4;
      c.stroke();
      c.lineWidth = 2;
      c.strokeStyle = following ? '#7afff0' : '#ffda6e';
      c.stroke();
    }
  }

  // A click in either view uses the same physical body, even when several share a name.
  hit(balls, view, x, y, touch, camera) {
    const k = SCALE * (camera?.zoom ?? 1);
    const left = camera?.x ?? 0;
    let distance = Infinity,
      found;
    const overview = x >= MAIN;
    for (const b of balls) {
      const dx = x - (overview ? mapX(b.x) : (b.x - left) * k);
      const dy = y - (overview ? mapY(b.y) : (b.y - view) * k);
      const reach = (overview ? 4 : b.r * k) + (touch ? 18 : 4);
      const d = dx * dx + dy * dy;
      if (d <= reach * reach && d < distance) {
        distance = d;
        found = b;
      }
    }
    return found;
  }
}
