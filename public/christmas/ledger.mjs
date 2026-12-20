import { MIXED, QUICKNET, parseCode, firstRelease, roundTime, scheduledRound } from './beacon.mjs';
import { verifyTicket } from './timestamp.mjs';
import { EVENT_ID, ZERO, checkDevice, checkIntent, digestBody, fields, logHash } from './registry.mjs';

export function asTicket(intent) {
  return { algorithm: MIXED, kind: 'receipt', code: intent.code, stamp: intent.stamp };
}

export function blankBook() {
  return { event: EVENT_ID, count: 0, head: ZERO, first: null, reveals: [], same: 0, blocked: 0 };
}

export async function validateRequest(device, intent, at, authority) {
  await checkDevice(device, authority);
  await checkIntent(intent);
  if (
    device.action !== 'approve' ||
    device.key !== intent.key ||
    !Number.isSafeInteger(at) ||
    device.at > at + 30000 ||
    Math.abs(intent.at - at) > 90000
  )
    throw Error('기기 승인 또는 요청 시각이 올바르지 않습니다.');
  const plan = parseCode(intent.code);
  if (!plan?.mixed) throw Error('K6 예약만 공식 기록에 남길 수 있습니다.');
  if (intent.action === 'reserve') {
    const ticket = await verifyTicket(asTicket(intent));
    if (ticket.issued > at + 1000) throw Error('예약의 시각 증명이 접수 시각보다 늦습니다.');
  }
  return plan;
}

// A conflicting submission is evidence of an attempt. It must not overwrite the first valid entry.
export async function classify(book, intent, at, snapshot, summary) {
  const plan = parseCode(intent.code);
  if (!summary.closed || summary.id !== intent.evidence || at < summary.asOf) return 'wrong-sheet';
  if (intent.action === 'reserve') {
    if (book.first) return book.first.code === intent.code ? 'same' : 'blocked';
    if (firstRelease(plan) < at + 15000) return 'late';
    const expected = await digestBody([
      MIXED,
      'start',
      QUICKNET,
      plan.round,
      plan.interval,
      snapshot.entries,
      [1, 1, 1],
    ]);
    if (plan.commitment !== expected) return 'wrong-sheet';
    return 'reserved';
  }
  if (!book.first || book.first.code !== intent.code) return 'blocked';
  const existing = book.reveals[intent.rank - 1];
  if (existing) return existing === intent.proof ? 'replayed' : 'conflict';
  if (book.reveals.length + 1 !== intent.rank || at < roundTime(scheduledRound(plan.round, plan.interval, intent.rank)))
    return 'out-of-order';
  return 'revealed';
}

export function addLine(book, entry) {
  const next = { ...book, count: entry.sequence, head: entry.hash };
  if (entry.status === 'reserved') next.first = asTicket(entry.intent);
  else if (entry.status === 'revealed') next.reveals = book.reveals.concat(entry.intent.proof);
  else if (entry.status === 'same') next.same++;
  else if (entry.status !== 'replayed') next.blocked++;
  return next;
}

// Recreate every decision from signed requests. A stored outcome label is never itself evidence.
export async function verifyBook(log, snapshot, summary, authority) {
  if (
    !fields(log, 'event entries count head') ||
    log.event !== EVENT_ID ||
    !Array.isArray(log.entries) ||
    log.entries.length !== log.count
  )
    throw Error('공식 기록의 행사 또는 건수가 일치하지 않습니다.');
  const used = new Set(),
    issued = new Map();
  let book = blankBook(),
    last = 0;
  for (const row of log.entries) {
    if (
      !fields(row, 'sequence at previous device intent status hash') ||
      row.sequence !== book.count + 1 ||
      row.previous !== book.head ||
      row.at < last ||
      used.has(row.intent?.token) ||
      row.hash !== (await logHash(row))
    )
      throw Error('공식 요청 이력의 순서 또는 연결 지문이 일치하지 않습니다.');
    await validateRequest(row.device, row.intent, row.at, authority);
    const permit = row.device.permit?.key;
    if (permit) {
      if (issued.has(permit) && issued.get(permit) !== row.device.signature)
        throw Error('같은 승인 링크로 다른 기기를 등록한 기록이 있습니다.');
      issued.set(permit, row.device.signature);
    }
    const status = await classify(book, row.intent, row.at, snapshot, summary);
    if (status !== row.status) throw Error('예약을 다시 계산한 결과와 서버가 기록한 판정이 다릅니다.');
    used.add(row.intent.token);
    book = addLine(book, row);
    last = row.at;
  }
  if (book.head !== log.head) throw Error('공식 기록의 마지막 지문이 다릅니다.');
  return book;
}
