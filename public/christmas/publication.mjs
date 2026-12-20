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

export async function compareSite(body, get, lanes = 5) {
  const list = body.files.filter((row) => row[0].startsWith(prefix));
  let position = 0;
  const mismatch = [],
    missing = [];
  await Promise.all(
    Array.from({ length: lanes }, async () => {
      while (position < list.length) {
        const [path, digest] = list[position++];
        try {
          const bytes = await get(sitePath(path));
          if ((await sum(bytes)) !== digest) mismatch.push(path.slice(prefix.length));
        } catch (e) {
          if (e instanceof Modification) mismatch.push(path.slice(prefix.length));
          else missing.push(path.slice(prefix.length));
        }
      }
    }),
  );
  requireMatch(mismatch.length === 0, '배포 파일 차이 (' + mismatch.slice(0, 5).join(', ') + ')');
  if (missing.length) throw Error(missing.length + '개 파일을 받지 못했습니다.');
  return list.length;
}
