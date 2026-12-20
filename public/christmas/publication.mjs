import { checkSignature, digestBody, fields, ZERO, EVENT_ID } from './registry.mjs';
import { AUTHORITY } from './authority.mjs';
import { verifyTimestamp } from './timestamp.mjs';

export const baseURL = 'https://unnie.best/christmas/';
export const fingerprintFile = 'public/christmas/publication.json';
export const repository = 'hwirys/hwirys.github.io';
export const branch = 'christmas-audit';
export const treeURL = 'https://api.github.com/repos/' + repository + '/git/trees/' + branch + '?recursive=1';
export const prefix = 'public/christmas/';
export const imprint = (body) => JSON.stringify(['unnie.best:christmas:release-v1', body]);
export const signable = (body, stamp) => [EVENT_ID, 'publish-v1', body, stamp];
const encoder = new TextEncoder();
const hex = (data) => Array.from(new Uint8Array(data), (b) => b.toString(16).padStart(2, '0')).join('');
export const sum = async (data) => hex(await crypto.subtle.digest('SHA-256', data));

// Object IDs are used for comparison with GitHub's Git tree. The signed digest of a file always uses SHA-256.
export async function blobId(data) {
  const head = encoder.encode('blob ' + data.byteLength + '\0');
  const buffer = new Uint8Array(head.length + data.byteLength);
  buffer.set(head);
  buffer.set(new Uint8Array(data), head.length);
  return hex(await crypto.subtle.digest('SHA-1', buffer));
}
export const sitePath = (path) => path.slice(prefix.length).replace(/(^|\/)index\.html$/, '$1');
export class Modification extends Error {}
function requireMatch(valid, what) {
  if (!valid) throw new Modification(what);
}
const shape = /^(?:public\/christmas\/|scripts\/|docs\/)[\w./-]+$/;
export async function checkHistory(bundle, authority = AUTHORITY) {
  requireMatch(Array.isArray(bundle) && bundle.length > 0 && bundle.length <= 300, '공개 이력 형식');
  let previous = ZERO,
    last = 0;
  const trail = [];
  for (const [i, record] of bundle.entries()) {
    const { body, stamp, signature } = record;
    requireMatch(
      fields(record, 'body stamp signature') &&
        fields(body, 'event site edition previous repository files') &&
        body.event === EVENT_ID &&
        body.site === baseURL &&
        body.edition === i + 1 &&
        body.previous === previous &&
        [repository, ''].includes(body.repository) &&
        Array.isArray(body.files),
      '배포 순서와 연결 지문',
    );
    requireMatch(await checkSignature(authority, signable(body, stamp), signature), '배포 서명');
    let issued;
    try {
      issued = await verifyTimestamp(imprint(body), stamp);
    } catch {
      throw new Modification('외부 시각 증명');
    }
    requireMatch(issued >= last, '시각 증명 순서');
    last = issued;
    const paths = new Set();
    for (const row of body.files) {
      requireMatch(Array.isArray(row) && row.length === 4, '파일 목록 형식');
      const [path, digest, oid, remote] = row;
      requireMatch(
        typeof path === 'string' &&
          shape.test(path) &&
          !path.includes('..') &&
          !path.includes('//') &&
          !paths.has(path) &&
          path !== fingerprintFile &&
          /^[0-9a-f]{64}$/.test(digest) &&
          /^[0-9a-f]{40}$/.test(oid) &&
          typeof remote === 'boolean',
        '파일 목록과 해시',
      );
      paths.add(path);
    }
    for (const path of [
      'public/christmas/index.html',
      'public/christmas/app.mjs',
      'public/christmas/live.mjs',
      'public/christmas/uniform.mjs',
      'public/christmas/snapshot.mjs',
      'public/christmas/method/Uniform.lean',
      'scripts/christmas-worker/worker.mjs',
    ])
      requireMatch(paths.has(path), path + ' 누락');
    previous = await digestBody(record);
    trail.push({ issued, hash: previous, body });
  }
  return trail;
}
export async function compareTree(tree, body, file) {
  if (!Array.isArray(tree?.tree) || tree.truncated !== false || !/^[0-9a-f]{40}$/.test(tree.sha))
    throw Error('GitHub 파일 목록 미수신');
  const expected = new Map(body.files.filter((r) => r[3]).map(([path, , hash]) => [path, hash]));
  expected.set(fingerprintFile, await blobId(file));
  const wrong = [];
  for (const item of tree.tree) {
    if (item.type === 'tree') continue;
    if (item.type !== 'blob' || item.mode !== '100644' || item.sha !== expected.get(item.path)) wrong.push(item.path);
    expected.delete(item.path);
  }
  wrong.push(...expected.keys());
  requireMatch(wrong.length === 0, 'GitHub 공개 소스 차이 (' + wrong.slice(0, 4).join(', ') + ')');
  return { tree: tree.sha, count: tree.tree.filter((row) => row.type === 'blob').length };
}

// GitHub's public cache can briefly serve the preceding edition even with a distinct query parameter.
// Only the authenticated predecessor qualifies. No result is accepted while any byte still differs.
export async function previousEdition(trail, file, now = Date.now()) {
  const age = now - trail.at(-1).issued;
  if (age < -60000 || age > 600000 || trail.length < 2) return null;
  const body = trail.at(-2).body;
  const earlier = JSON.parse(new TextDecoder().decode(file)).slice(0, -1);
  const manifest = encoder.encode(JSON.stringify(earlier) + '\n');
  const digests = new Map(body.files.map(([key, sha]) => [key, sha]));
  digests.set(fingerprintFile, await sum(manifest));
  return { body, manifest, digests };
}

// Only a byte-for-byte match with the signed predecessor may be classified as a delayed response.
export async function compareCurrentTree(tree, body, file, prior, retry) {
  const compare = async (listing) => {
    try {
      return await compareTree(listing, body, file);
    } catch (error) {
      if (!(error instanceof Modification) || !prior) throw error;
      const earlier = await compareTree(listing, prior.body, prior.manifest).catch(() => null);
      if (!earlier) throw error;
      return null;
    }
  };
  const exact = await compare(tree);
  if (exact) return exact;
  if (retry) {
    const current = await compare(await retry());
    if (current) return current;
  }
  throw Error('GitHub가 서명된 직전 판을 반환했습니다. 새 판 확인을 기다립니다.');
}

export async function compareSite(body, get, lanes = 5, prior = null) {
  const list = body.files.filter((row) => row[0].startsWith(prefix));
  return compareFiles(list, (path) => get(sitePath(path)), '배포 파일', lanes, prior);
}

// The public CDN is independent of this origin. Only listed paths can be checked without a Git tree.
export const rawBase = 'https://raw.githubusercontent.com/' + repository + '/refs/heads/' + branch + '/';
export async function compareOriginals(body, publication, get, prior = null) {
  const list = body.files.filter((row) => row[3]);
  list.unshift([fingerprintFile, await sum(publication)]);
  const short = rawBase.replace('/refs/heads/', '/');
  const fetchPath = (name, retry) => get((retry ? short : rawBase) + name + '?edition=' + body.edition);
  return compareFiles(list, fetchPath, 'GitHub 원본', 4, prior);
}

async function compareFiles(list, get, label, lanes, prior) {
  let stale = false;
  let position = 0;
  const mismatch = [],
    missing = [];
  await Promise.all(
    Array.from({ length: lanes }, async () => {
      while (position < list.length) {
        const [path, digest] = list[position++];
        try {
          let actual = await sum(await get(path));
          const old = prior?.digests.get(path);
          if (actual !== digest && actual === old) actual = await sum(await get(path, true));
          if (actual === digest) continue;
          if (actual === old) stale = true;
          else mismatch.push(path.replace(prefix, ''));
        } catch (e) {
          if (e instanceof Modification) mismatch.push(path.replace(prefix, ''));
          else missing.push(path);
        }
      }
    }),
  );
  requireMatch(mismatch.length === 0, label + ' 차이 (' + mismatch.slice(0, 5).join(', ') + ')');
  if (stale) throw Error(label + '에서 서명된 직전 판이 함께 전달됐습니다. 새 판 확인을 기다립니다.');
  if (missing.length) throw Error(label + ' 중 ' + missing.length + '개를 받지 못했습니다.');
  return list.length;
}

export const archivePath = 'pushes.json';
export const gitAPI = 'https://api.github.com/repos/' + repository;
export const gitActivity = gitAPI + '/activity?ref=' + branch + '&per_page=100';

export function pushRecord(event, entry) {
  const { before, after, timestamp, activity_type, ref } = event;
  requireMatch(
    ref === 'refs/heads/' + branch && ['push', 'branch_creation'].includes(activity_type),
    'GitHub 활동 종류 또는 브랜치',
  );
  return {
    edition: entry.body.edition,
    hash: entry.hash,
    commit: after,
    previous: before,
    id: event.id,
    at: Date.parse(timestamp),
  };
}

// Each edition can cover the GitHub event of its predecessor, since its own commit does not yet exist at signing.
export function checkPushes(saved, trail, events = [], head = null) {
  const editions = trail.slice(0, -1).filter((entry) => entry.body.repository === repository);
  requireMatch(Array.isArray(saved) && editions.length === saved.length, '이전 판의 GitHub 기록 수');
  let previous = '0'.repeat(40);
  const commits = new Set();
  for (const [i, entry] of editions.entries()) {
    const row = saved[i];
    requireMatch(
      fields(row, 'edition hash commit previous id at') &&
        row.edition === entry.body.edition &&
        row.hash === entry.hash &&
        row.previous === previous &&
        /^[a-f0-9]{40}$/.test(row.commit) &&
        row.commit !== previous &&
        !commits.has(row.commit) &&
        Number.isSafeInteger(row.id) &&
        row.id > 0 &&
        Number.isSafeInteger(row.at) &&
        row.at >= entry.issued &&
        row.at <= trail[row.edition].issued,
      'GitHub 반영 순서 또는 시각',
    );
    const event = events.find((item) => item.id === row.id);
    if (event) {
      const live = pushRecord(event, entry);
      requireMatch(
        Object.keys(live).every((k) => live[k] === row[k]),
        '저장된 GitHub 활동과 원본 차이',
      );
    }
    previous = row.commit;
    commits.add(previous);
  }
  if (head && saved.length) {
    requireMatch(
      head.parents?.length === 1 && head.parents[0].sha === previous && !commits.has(head.sha),
      '검사한 GitHub 커밋이 직전 판의 커밋에서 이어지지 않습니다.',
    );
  }
  return saved;
}
