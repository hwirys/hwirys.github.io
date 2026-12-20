import { AUTHORITY } from './authority.mjs';
import { EVENT_ID, ZERO, fields, digestBody, checkSignature, validWord } from './registry.mjs';
import { repository, Modification } from './publication.mjs';
import { verifyTimestamp } from './timestamp.mjs';

export const receiptBranch = 'christmas-receipts';
export const firstMeasured = 6;
export const receiptPath = (edition) => 'deployments/' + edition + '.json';
export const receiptUrl = (edition) =>
  'https://raw.githubusercontent.com/' + repository + '/refs/heads/' + receiptBranch + '/' + receiptPath(edition);
export const measurementBody = (body) => [EVENT_ID, 'worker-observation-v1', body];
export const measuredTime = (body, signature) => JSON.stringify([EVENT_ID, 'worker-stamp-v1', body, signature]);
export const versionId = (value) =>
  typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value);
const requireSame = (ok, reason) => {
  if (!ok) throw new Modification(reason);
};

// This attests to observations, including the bytes fetched through the authenticated Workers API.
// The version label reported by a running program alone is never evidence of its past behavior.
export async function verifyMeasurements(records, trail, pushes = [], authority = AUTHORITY) {
  requireSame(
    Array.isArray(records) && records.length > 0 && records.length === trail.length - firstMeasured + 1,
    '서버 배포 기록 수',
  );
  let previous = ZERO,
    last;
  const verified = [];
  for (const [i, record] of records.entries()) {
    requireSame(fields(record, 'body signature stamp'), '배포 기록 형식');
    const { body: b, signature, stamp } = record;
    const release = trail[i + firstMeasured - 1];
    const push = pushes.find((p) => p.edition === release.body.edition);
    requireSame(
      fields(
        b,
        'edition release commit pushed id no created deployed bytes bundle wrangler count head evidence previous',
      ) &&
        b.edition === release.body.edition &&
        b.release === release.hash &&
        b.previous === previous &&
        /^[0-9a-f]{40}$/.test(b.commit) &&
        versionId(b.id) &&
        validWord(b.bundle) &&
        validWord(b.head) &&
        validWord(b.evidence) &&
        /^\d+\.\d+\.\d+$/.test(b.wrangler) &&
        (b.count === 0) === (b.head === ZERO) &&
        [b.pushed, b.no, b.created, b.deployed, b.bytes, b.count].every((n) => Number.isSafeInteger(n) && n >= 0) &&
        b.no > 0 &&
        b.bytes > 0 &&
        release.issued <= b.pushed &&
        b.pushed <= b.created &&
        b.created <= b.deployed &&
        (!push || (push.commit === b.commit && push.at === b.pushed)) &&
        (!last || (b.no > last.no && b.deployed >= last.deployed && b.count >= last.count && b.id !== last.id)),
      'GitHub 반영 또는 서버 배포 순서',
    );
    requireSame(await checkSignature(authority, measurementBody(b), signature), '서버 관측 서명');
    let issued;
    try {
      issued = await verifyTimestamp(measuredTime(b, signature), stamp);
    } catch {
      throw new Modification('서버 관측 시각 증명');
    }
    requireSame(issued + 1000 >= b.deployed && (!i || issued >= verified.at(-1).issued), '서버 관측 시각 순서');
    previous = await digestBody(record);
    verified.push({ ...b, issued, hash: previous });
    last = b;
  }
  return verified;
}

export function compareExecution(measures, version, summary, log) {
  const last = measures.at(-1);
  requireSame(last && last.id === version?.id && last.created === Date.parse(version.timestamp), '실행 서버의 버전');
  requireSame(summary.id === last.evidence, '기록한 출석 집계와 현재 집계');
  if (!log) return last;
  for (const row of measures) {
    requireSame(
      row.count <= log.count && (row.count === 0 || log.entries[row.count - 1]?.hash === row.head),
      '공개해 둔 공식 기록이 삭제되거나 변경됐습니다.',
    );
  }
  for (const item of log.entries) {
    const observed = measures.find((row) => row.id === item.intent.version);
    requireSame(observed && observed.deployed <= item.at + 1000, '방송 기기가 서명한 서버 버전');
    const next = measures.find((row) => row.edition === observed.edition + 1);
    requireSame(!next || item.at <= next.deployed + 60000, '공식 요청에 기록한 서버 교체 시각');
  }
  return last;
}
