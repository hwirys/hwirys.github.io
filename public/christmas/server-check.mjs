import { checkEvidence, EVENT_ID } from './registry.mjs';
import { verifyMeasurements, receiptUrl, compareExecution, receiptBranch, receiptPath } from './deployment.mjs';
import { archivePath, checkHistory, checkPushes, gitAPI, Modification } from './publication.mjs';

export async function getMeasurements(edition, get) {
  const url = receiptUrl(edition);
  // Keep an API fallback for a stale negative result at the raw file CDN during the deployment window.
  for (const path of [
    url,
    url.replace('/refs/heads/', '/'),
    gitAPI + '/contents/' + receiptPath(edition) + '?ref=' + receiptBranch,
  ]) {
    try {
      const data = await get(path);
      if (path.startsWith(gitAPI + '/')) {
        if (data.encoding !== 'base64') continue;
        return JSON.parse(atob(data.content));
      }
      return data;
    } catch {}
  }
  throw Error('GitHub에 남긴 서버 배포 기록을 받지 못했습니다. 잠시 후 다시 확인하세요.');
}

export async function reviewServer(trail, pushes, evidence, summary, log, get) {
  if (evidence?.event !== EVENT_ID) throw new Modification('행사 식별자 불일치');
  const live = await checkEvidence(evidence.snapshot);
  const raw = await getMeasurements(trail.length, get);
  const series = await verifyMeasurements(raw, trail, pushes);
  const current = compareExecution(series, evidence.version, live, log);
  if (live.id !== summary.id) {
    if (live.asOf > summary.asOf && series.slice(0, -1).some((item) => item.evidence === summary.id)) {
      const error = Error('새로 서명한 출석 집계가 게시됐습니다. 승인 상태는 유지됩니다.');
      error.reload = true;
      throw error;
    }
    throw new Modification('방송 기기와 서버의 출석 집계 불일치');
  }
  return { current, series };
}

let previous;
export async function serverCheck(log, summary, signal) {
  if (location.origin !== 'https://unnie.best') return;
  const get = async (path) => {
    const response = await fetch(path, {
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(13000)]) : AbortSignal.timeout(13000),
    });
    if (!response.ok) throw Error('서버 대조 자료를 받지 못했습니다.');
    return response.json();
  };
  try {
    const live = await get('/christmas/api/evidence');
    if (previous && previous.current.id === live?.version?.id && Date.now() - previous.time < 60000) {
      if ((await checkEvidence(live.snapshot)).id !== summary.id) throw new Modification('출석 집계 변경');
      return compareExecution(previous.series, live.version, summary, log);
    }
    const [editions, history] = await Promise.all([
      get('/christmas/publication.json'),
      get('/christmas/' + archivePath),
    ]);
    const trail = await checkHistory(editions);
    const pushes = checkPushes(history, trail);
    const result = await reviewServer(trail, pushes, live, summary, log, get);
    signal?.throwIfAborted();
    previous = { ...result, time: Date.now() };
    return result.current;
  } catch (error) {
    signal?.throwIfAborted();
    if (error.reload) throw error;
    if (error instanceof Modification) throw Error('변조 의심 경고. ' + error.message + ' 공식 예약을 중단했습니다.');
    throw Error('서버 기록 대조 보류. ' + error.message);
  }
}
