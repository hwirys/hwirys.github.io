export const RUN_TIME = 45;
export const SLOW_INTERVAL = 120;
export const ONE_EACH = Object.freeze([1, 1, 1]);

export function cueFor(rank, total, speed = 1) {
  const final = rank === total;
  // End the race with the crossing itself. The short lead gives the hatch time to open.
  return { first: rank === 1, final, lead: Math.min(1.45, 0.39 + speed * 0.32), finish: RUN_TIME, stop: RUN_TIME };
}

// Retiming the recording preserves every contact. A long wait on a zigzag uses its allotted
// screen time, and even a very short final drop gets a full close-up. Smooth the playback
// rates on either side of each cut with a monotone cubic to avoid stops or rewinding.
const beats = [0, 0.15, 0.34, 0.526, 0.72, 0.8, 0.856, 0.964, 1];
export function replayClock(plan) {
  const points = plan.splits.map((tick) => tick / plan.end);
  const slopes = points.slice(1).map((q, i) => (q - points[i]) / (beats[i + 1] - beats[i]));
  const rates = points.map((p, i) => {
    if (!i) return slopes[0] * 1.23;
    if (i === slopes.length) return slopes.at(-1) * 0.42;
    return 2 / (1 / slopes[i] + 1 / slopes[i - 1]);
  });
  return { points, rates };
}

export function travel(clock, turn, recording) {
  if (clock <= turn.lead) return 0;
  if (clock >= turn.finish) return 1;
  const t = (clock - turn.lead) / (turn.finish - turn.lead);
  if (!recording) return t;
  const { points, rates } = recording;
  const i = beats.findIndex((v) => v > t) - 1;
  const w = beats[i + 1] - beats[i];
  const f = (t - beats[i]) / w;
  const p = f * f * (3 - 2 * f);
  const correction = w * f * (1 - f) * (rates[i] * (1 - f) - rates[i + 1] * f);
  return (1 - p) * points[i] + p * points[i + 1] + correction;
}
