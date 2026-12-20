import {
  baseURL,
  checkHistory,
  compareSite,
  compareOriginals,
  previousEdition,
  compareTree,
  archivePath,
  checkPushes,
  fingerprintFile,
  gitAPI,
  gitActivity,
  repository,
  branch,
  treeURL,
  Modification,
} from './publication.mjs';

const request = globalThis.fetch.bind(globalThis);
const real =
  typeof location !== 'undefined' && ['https://unnie.best', 'http://localhost:8792'].includes(location.origin);
const anchor = 'unnie.christmas.release.v1';
const path = real ? new URL('/christmas/', location.href).href : baseURL;
const statusKey = 'releaseState';
const time = (ms) => new Date(ms + 32400000).toISOString().slice(0, 19).replace('T', ' ') + ' KST';
const read = (buf) => JSON.parse(new TextDecoder().decode(buf));
const rateKey = 'unnie.christmas.github.reset';
class Limited extends Error {}
let until = 0;
function cooldown() {
  try {
    const saved = Number(localStorage.getItem(rateKey));
    if (saved > until && saved <= Date.now() + 3600000) until = saved;
  } catch {}
  return Date.now() < until;
}
async function get(url, site = false) {
  const github = url.startsWith(gitAPI + '/');
  if (github && cooldown()) throw new Limited();
  const response = await request(url, {
    cache: 'no-store',
    credentials: 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    signal: AbortSignal.timeout(15000),
  });
  if (
    github &&
    (response.status === 429 || (response.status === 403 && response.headers.get('x-ratelimit-remaining') === '0'))
  ) {
    const reset = Number(response.headers.get('x-ratelimit-reset')) * 1000;
    const retry = Number(response.headers.get('retry-after')) * 1000;
    until = Math.min(Date.now() + 3600000, Math.max(reset || 0, Date.now() + (retry || 60000)));
    try {
      localStorage.setItem(rateKey, String(until));
    } catch {}
    throw new Limited();
  }
  if (site && (response.status === 404 || response.status === 410)) throw new Modification('공개 파일 누락');
  if (!response.ok) throw Error('HTTP ' + response.status);
  return response.arrayBuffer();
}

async function newerPublication(listing, current) {
  // During a rollout GitHub receives the new, signed edition before the site. Check its complete tree first.
  const id = listing.tree?.find((entry) => entry.path === fingerprintFile)?.sha;
  if (!/^[a-f0-9]{40}$/.test(id)) return false;
  try {
    const blob = read(await get(gitAPI + '/git/blobs/' + id));
    if (blob.encoding !== 'base64' || blob.size > 8000000) return false;
    const file = Uint8Array.from(atob(blob.content), (c) => c.charCodeAt(0));
    const next = await checkHistory(read(file));
    if (next.length <= current.length || next[current.length - 1]?.hash !== current.at(-1).hash) return false;
    await compareTree(listing, next.at(-1).body, file);
    return true;
  } catch {
    return false;
  }
}

async function githubVersion(trail, file, previous) {
  const { body } = trail.at(-1);
  let listing;
  try {
    listing = read(await get(treeURL + '&edition=' + body.edition));
  } catch (error) {
    if (!(error instanceof Limited)) throw error;
    const count = await compareOriginals(body, file, (url) => get(url, true), previous);
    return { count, originals: true };
  }
  let tree;
  try {
    tree = await compareTree(listing, body, file);
  } catch (err) {
    if (err instanceof Modification && previous) {
      const old = await compareTree(listing, previous.body, previous.manifest).catch(() => null);
      if (old) throw Error('GitHub가 서명된 직전 판을 반환했습니다. 새 판 확인을 기다립니다.');
    }
    if (err instanceof Modification && (await newerPublication(listing, trail)))
      throw Error('서명된 다음 판을 배포하는 중입니다. 잠시 후 페이지를 새로고침하세요.');
    throw err;
  }
  // The commit author sets the Git timestamp. Only use GitHub's event for the corresponding branch head.
  try {
    const [activity, head] = await Promise.all([
      get(gitActivity + '&edition=' + body.edition).then(read),
      get(gitAPI + '/commits/' + branch + '?edition=' + body.edition).then(read),
    ]);
    // With a branch ref GitHub may return its commit ID as the root, or the underlying tree ID.
    if (head.sha !== tree.tree && head.commit.tree.sha !== tree.tree) return tree;
    const relevant = activity.filter((a) => a.ref === 'refs/heads/' + branch);
    if (relevant.some((a) => ['force_push', 'branch_deletion'].includes(a.activity_type)))
      throw new Modification('GitHub에서 이력을 덮어쓰거나 삭제한 기록이 있습니다.');
    const row = relevant.find((a) => a.after === head.sha);
    if (row) {
      const at = Date.parse(row.timestamp);
      if (row.before !== (head.parents[0]?.sha ?? '0'.repeat(40)) || at < trail.at(-1).issued)
        throw new Modification('GitHub 반영 시각 또는 이전 커밋 불일치');
      if (Number.isSafeInteger(at)) tree.pushed = at;
    }
    tree.activity = relevant;
    tree.head = head;
    tree.commit = head.sha;
  } catch (e) {
    if (e instanceof Modification) throw e;
    // The tree check stands independently of the optional activity timestamp.
  }
  return tree;
}
function remember(trail) {
  let old;
  try {
    old = JSON.parse(localStorage.getItem(anchor));
  } catch {
    return false;
  }
  if (old && trail[old.edition - 1]?.hash !== old.hash)
    throw new Modification('이전에 검증한 배포 이력이 삭제되거나 바뀌었습니다.');
  try {
    localStorage.setItem(anchor, JSON.stringify({ edition: trail.length, hash: trail.at(-1).hash }));
    return true;
  } catch {
    return false;
  }
}

export function update(state, message, info = {}) {
  document.documentElement.dataset[statusKey] = state;
  for (const el of document.querySelectorAll('[data-publication]')) {
    el.textContent = message;
  }
  const alert = document.getElementById('integrity-alert');
  if (alert) {
    alert.hidden = state !== 'changed' && state !== 'unavailable';
    alert.textContent = message;
  }
  for (const el of document.querySelectorAll('[data-history]')) {
    if (!info.trail) continue;
    const { trail, tree } = info,
      latest = trail.at(-1);
    el.replaceChildren();
    function item(name, body) {
      const tag = document.createElement(name);
      tag.textContent = body;
      el.append(tag);
      return tag;
    }
    item(
      'p',
      '배포별 파일 목록을 운영자 서명과 Sigstore 시각 증명으로 확인합니다. 시각은 파일 목록의 존재 시한입니다.',
    );
    for (const [i, entry] of trail.entries()) {
      const prev = new Map((trail[i - 1]?.body.files ?? []).map((row) => [row[0], row[1]]));
      const changed = entry.body.files.filter((row) => prev.get(row[0]) !== row[1]).map((row) => row[0]);
      const current = new Set(entry.body.files.map((row) => row[0]));
      for (const name of prev.keys()) if (!current.has(name)) changed.push(name);
      item(
        'p',
        '제' +
          (i + 1) +
          '판　' +
          time(entry.issued) +
          '　' +
          (i ? '변경 ' : '처음 기록한 파일 ') +
          changed.length +
          '개',
      );
      const event = info.pushes?.find((row) => row.edition === i + 1);
      if (event) {
        const source = item('a', 'GitHub 반영 ' + time(event.at) + '　' + event.commit.slice(0, 10));
        source.href = 'https://github.com/' + repository + '/commit/' + event.commit;
        source.target = '_blank';
        source.rel = 'noreferrer';
      }
      if (i && changed.length) item('small', changed.map((x) => x.replace('public/christmas/', '')).join(', '));
    }
    item('p', '현재 배포 기록 지문');
    item('code', latest.hash);
    if (tree) {
      item('p', 'GitHub의 파일 ' + tree.count + '개와 지문 일치');
      if (tree.originals)
        item(
          'p',
          'GitHub API 요청 한도에 도달해 원본을 직접 대조했습니다. 목록 밖의 파일과 최신 반영 시각은 확인되지 않았습니다.',
        );
      item(
        'p',
        tree.pushed ? 'GitHub에 반영된 시각　' + time(tree.pushed) : 'GitHub 반영 시각은 아직 확인되지 않았습니다.',
      );
      if (tree.commit) {
        const source = item('a', '검사한 커밋 ' + tree.commit.slice(0, 10));
        source.href = 'https://github.com/' + repository + '/commit/' + tree.commit;
        source.target = '_blank';
        source.rel = 'noreferrer';
      }
      const a = item('a', 'GitHub 변경 이력');
      a.href = 'https://github.com/' + repository + '/commits/' + branch + '/';
      a.rel = 'noreferrer';
      a.target = '_blank';
    }
    const dl = item('a', '서명된 파일 목록 저장');
    dl.href = path + 'publication.json';
    dl.download = 'publication.json';
    item(
      'p',
      '브라우저는 이 주소에서 다시 받은 파일을 비교합니다. 서버에서 실행 중인 프로그램 전체와 검사 화면 자체를 독립적으로 보증할 수는 없습니다.',
    );
  }
  for (const el of document.querySelectorAll('[data-source-warning]')) {
    el.hidden = !['changed', 'unavailable'].includes(state);
    el.textContent = message;
  }
  for (const button of document.querySelectorAll('[data-inspect-again]')) button.disabled = state === 'working';
}

let pending, prior;
export function verifyRelease() {
  if (!real) return Promise.resolve({ status: 'offline' });
  if (pending) return pending;
  if (!prior) update('working', '배포 파일과 변경 이력을 확인하고 있습니다.');
  pending = (async () => {
    const info = {};
    try {
      const file = await get(path + 'publication.json', true);
      let trail;
      try {
        trail = await checkHistory(read(file));
      } catch (e) {
        throw new Modification(e instanceof Modification ? e.message : '배포 이력의 형식 또는 서명');
      }
      const { body, hash } = trail.at(-1);
      info.trail = trail;
      if (prior && prior !== hash) {
        if (!trail.some((t) => t.hash === prior)) throw new Modification('기존 공개 이력과의 연결이 끊어졌습니다.');
        throw Error('새로 서명한 버전이 공개되었습니다. 이 탭은 이전 버전입니다.');
      }
      let saved;
      const load = async (name) => {
        const bytes = await get(path + name, true);
        if (name === archivePath) saved = bytes;
        return bytes;
      };
      const previous = await previousEdition(trail, file);
      const githubCheck = body.repository ? githubVersion(trail, file, previous) : Promise.resolve(null);
      const [site, remote] = await Promise.allSettled([compareSite(body, load, 5, previous), githubCheck]);
      for (const res of [site, remote])
        if (res.status === 'rejected' && res.reason instanceof Modification) throw res.reason;
      if (site.status === 'rejected') throw Error('배포 파일 검사 미완료. ' + site.reason.message);
      if (remote.status === 'rejected') throw Error('GitHub 응답을 확인할 수 없습니다. ' + remote.reason.message);
      info.tree = remote.value;
      if (saved) {
        info.pushes = checkPushes(read(saved), trail, info.tree?.activity, info.tree?.head);
      }
      const pinned = remember(trail);
      prior = hash;
      const status = info.tree?.originals ? 'files' : body.repository ? 'match' : 'signed';
      const result =
        '제' +
        trail.length +
        '판, 사이트 파일 ' +
        site.value +
        '개와 서명된 목록이 일치합니다. ' +
        (info.tree?.originals
          ? 'GitHub 공개 원본 ' + info.tree.count + '개도 일치합니다. 추가 파일은 확인할 수 없습니다.'
          : info.tree
            ? 'GitHub 공개 소스도 일치합니다.'
            : 'GitHub 대조는 아직 시작하지 않았습니다.') +
        (pinned ? '' : ' 이 기기에는 이전 지문을 보관할 수 없습니다.');
      update(status, result, info);
      return { status, hash, body, tree: info.tree };
    } catch (e) {
      const changed = e instanceof Modification;
      const status = changed ? 'changed' : 'unavailable';
      const message = changed
        ? '변조 의심 경고. ' + e.message + ' 공식 예약을 중단했습니다.'
        : '소스 검증 보류. ' + e.message + ' 변경 여부를 판단할 수 없습니다.';
      update(status, message, info);
      return { status, message };
    }
  })().finally(() => {
    pending = null;
  });
  return pending;
}
export async function requireCheckedVersion() {
  const check = await verifyRelease();
  if (!['match', 'files'].includes(check.status)) throw Error(check.message || '공식 사이트의 파일 확인이 필요합니다.');
  return check;
}
if (!real && typeof document !== 'undefined') {
  for (const el of document.querySelectorAll('.integrity-status')) el.hidden = true;
}
if (real) {
  // The active tab may remain open throughout a long broadcast.
  setInterval(() => {
    if (!document.hidden) verifyRelease();
  }, 300000);
  for (const retry of document.querySelectorAll('[data-inspect-again]')) retry.onclick = () => verifyRelease();
  verifyRelease();
  let since = Date.now();
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && Date.now() - since > 60000) {
      since = Date.now();
      verifyRelease();
    }
  });
}
