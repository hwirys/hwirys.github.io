import { API } from './registry.mjs';

export const connected =
  typeof location !== 'undefined' && (location.origin === 'https://unnie.best' || location.hostname === 'localhost');

export async function api(path, data, signal) {
  if (!connected) throw Error('서버 기록은 unnie.best의 온라인 추첨기에서 확인할 수 있습니다.');
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.throwIfAborted();
  signal?.addEventListener('abort', abort, { once: true });
  const timeout = setTimeout(abort, 15000);
  try {
    const res = await fetch(API + path, {
      method: data ? 'POST' : 'GET',
      headers: data ? { 'Content-Type': 'application/json' } : undefined,
      body: data ? JSON.stringify(data) : undefined,
      cache: 'no-store',
      redirect: 'error',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: controller.signal,
    });
    if (!res.headers.get('content-type')?.startsWith('application/json'))
      throw Error('공식 기록 서버의 응답을 확인할 수 없습니다.');
    const result = await res.json();
    if (!res.ok) throw Error(result.error || '기록 서버에 접속하지 못했습니다.');
    return result;
  } catch (e) {
    signal?.throwIfAborted();
    if (controller.signal.aborted || e instanceof TypeError)
      throw Error('기록 서버 연결이 끊겼습니다. 같은 요청으로 다시 시도하세요.');
    throw e;
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', abort);
  }
}
