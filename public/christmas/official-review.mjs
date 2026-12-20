import { MIXED, watchCode } from './beacon.mjs';
import { replayOfficial } from './official-replay.mjs';
import { readOfficial } from './registry-client.mjs';
import { snapshot } from './snapshot.mjs';

export const officialSetup = () => ({ entries: snapshot.entries, quotas: [1, 1, 1], mixed: true });

export const reconstruct = (...args) => replayOfficial(snapshot.entries, ...args);

export async function compareOfficial(record, signal) {
  const { book } = await readOfficial(signal);
  if (record.algorithm !== MIXED || book.first?.code !== watchCode(record))
    return '이 기록은 공식 예약과 별개인 연습입니다.';
  if (record.stamp && book.first.stamp !== record.stamp) throw Error('일정은 같지만 공식 예약의 시각 증명과 다릅니다.');
  const checked = Math.min(record.winners.length, book.reveals.length);
  for (let i = 0; i < checked; i++)
    if (book.reveals[i] !== record.winners[i].proof) throw Error('공식 발표와 계산한 결과가 다릅니다.');
  const extra = record.winners.length > checked ? ' 이후 회차는 방송 발표를 기다리고 있습니다.' : '';
  return '공식 예약 1건과 일치합니다. 발표 ' + checked + '건 일치, 거부된 요청 ' + book.blocked + '건.' + extra;
}
