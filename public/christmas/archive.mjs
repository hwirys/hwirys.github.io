import { longDivision } from './calculation.mjs';
import { audit, rangesAt } from './live.mjs';
import { MIXED, watchCode } from './beacon.mjs';
import { PRACTICE, DEVICE, mixedWord } from './uniform.mjs';
import { verifyBook } from './ledger.mjs';
import { checkEvidence } from './registry.mjs';

export function eligibleForArchive(record) {
  return (
    !!record?.winners?.length &&
    record.mode !== 'check' &&
    (record.algorithm === MIXED || ([PRACTICE, DEVICE].includes(record.algorithm) && record.mode === 'demo'))
  );
}

// Names and other user text never become Lean source. Position zero is the first row of a team's sorted roster.
export function witness(record) {
  if (!eligibleForArchive(record)) throw Error('이 추첨 방식은 지원하지 않습니다.');
  const parts = ['namespace Christmas', 'set_option maxRecDepth 8192', 'set_option maxHeartbeats 2000000'];
  const word = (h) => '⟨0x' + BigInt('0x' + h).toString(16) + ', by decide⟩';
  for (const w of record.winners) {
    const rows = rangesAt(record, w.rank);
    const weights = rows.map((r) => r.end - r.start + 1);
    const index = rows.findIndex((r) => r.name === w.name);
    if (index < 0 || index !== rows.findIndex((r) => r.start <= w.ball && w.ball <= r.end))
      throw Error('공 번호와 명단의 위치가 다릅니다.');
    const n = weights.reduce((sum, c) => sum + c, 0);
    const i = w.rank;
    if (!Number.isInteger(i) || i < 1 || i > 3) throw Error('팀 순서가 다릅니다.');
    let value;
    const number = BigInt(w.ball).toString();
    parts.push('def weights' + i + ' : List Nat := [' + weights.join(',') + ']');
    if (record.algorithm === MIXED) {
      const inputs = [w.pulse, ...(w.pulse.extra ?? [])].map((p) => mixedWord(p, w.rank));
      value = inputs.at(-1).word;
      const mask = inputs.map((x) => word(x.local));
      const tape = inputs.reduceRight((tail, x) => '(' + word(x.drand) + ', ' + tail + ')', '()');
      parts.push(
        'def masks' + i + ' : List (Word 160) := [' + mask.join(',') + ']',
        'def inputs' + i + ' : Tape masks' + i + ' := ' + tape,
        'theorem trace' +
          i +
          ' : trials ' +
          n +
          ' masks' +
          i +
          ' inputs' +
          i +
          ' = List.replicate ' +
          (inputs.length - 1) +
          ' none ++ [some ' +
          number +
          '] := by decide',
        '#print axioms trace' + i,
        'theorem replay' +
          i +
          ' : run weights' +
          i +
          '.sum masks' +
          i +
          ' inputs' +
          i +
          ' = some ' +
          number +
          ' := by decide',
      );
    } else {
      value = BigInt('0x' + w.nonce);
      const x = '0x' + value.toString(16);
      parts.push(
        'theorem replay' +
          i +
          ' : ' +
          x +
          ' < cut 256 ' +
          n +
          ' ∧ ' +
          x +
          ' % ' +
          n +
          ' + 1 = ' +
          number +
          ' := by decide',
      );
    }
    const blocks = longDivision(value, n).map(({ part }) => '(' + part.length + ',' + Number(part) + ')');
    parts.push(
      'def digits' + i + ' : List Block := [' + blocks.join(',') + ']',
      'theorem division' +
        i +
        ' : digits' +
        i +
        '.foldl appendDigits 0 = ' +
        value +
        ' ∧ digits' +
        i +
        '.foldl (divideStep ' +
        n +
        ') 0 + 1 = ' +
        number +
        ' := by decide',
      '#print axioms division' + i,
      'theorem assigned' +
        i +
        ' : weights' +
        i +
        '.sum = ' +
        n +
        ' ∧ owner weights' +
        i +
        ' ' +
        number +
        ' = some ' +
        index +
        ' := by decide',
      '#print axioms replay' + i,
      '#print axioms assigned' + i,
    );
  }
  parts.push('end Christmas', '');
  return parts.join('\n');
}

export async function inspectArchive({ result, official }) {
  if (!eligibleForArchive(result)) throw Error('지원하지 않는 기록입니다.');
  const record = await audit(result);
  let count = 0;
  if (official) {
    if (record.algorithm !== MIXED) throw Error('데모에는 공식 예약이 없습니다.');
    const { log, snapshot } = official;
    const summary = await checkEvidence(snapshot);
    const book = await verifyBook(log, snapshot, summary);
    if (!book.first || book.first.code !== watchCode(record) || book.first.stamp !== record.stamp)
      throw Error('공식 예약과 계산 자료가 다릅니다.');
    count = Math.min(book.reveals.length, record.winners.length);
    for (let i = 0; i < count; i++)
      if (book.reveals[i] !== record.winners[i].proof) throw Error('공식 발표와 계산 결과가 다릅니다.');
  }
  return { record, count, lean: witness(record) };
}
