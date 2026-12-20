import { roundFor, roundTime, watchCode } from './beacon.mjs';
import { LiveDraw, matchSetup, rangesAt } from './live.mjs';
import { completeSources, fetchSources, scheduleOf } from './sources.mjs';
// The public record holds only the signed request and the broadcaster's claims.
// Recover the actual names directly from the announced schedule, even if the broadcaster goes away.
export async function replayOfficial(entries, book, signal, previous, source = fetchSources, now = Date.now()) {
  if (!book.first) return null;
  const { code, stamp } = book.first;
  const draw =
    previous && watchCode(previous) === code && previous.stamp === stamp
      ? await LiveDraw.restore(previous, code)
      : new LiveDraw(await matchSetup({ entries, quotas: [1, 1, 1], mixed: true }, code, stamp));
  const plan = scheduleOf(draw.record);
  for (let i = draw.record.winners.length; i < 3; i++) {
    const rank = i + 1;
    const target = roundFor(draw.record, rank);
    if (roundTime(target) > now && !book.reveals[i]) break;
    signal?.throwIfAborted();
    const pulse = await source(target, plan, signal, draw.record.winners[0]?.pulse.nist);
    await draw.acceptPulse(await completeSources(pulse, plan, rank, draw.remaining, signal));
    await draw.next();
  }
  for (const [i, proof] of book.reveals.entries()) {
    if (draw.record.winners[i]?.proof !== proof)
      throw Error(i + 1 + '번째 발표와 공개 난수로 계산한 당첨자가 다릅니다.');
  }
  for (const w of draw.record.winners) {
    const band = rangesAt(draw.record, w.rank).find((row) => row.start <= w.ball && w.ball <= row.end);
    if (band?.name !== w.name || band.end - band.start + 1 !== w.tickets)
      throw Error(w.rank + '번째 공의 주인이 명단과 다릅니다.');
  }
  return draw.record;
}
