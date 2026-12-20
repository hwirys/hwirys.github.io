// Keep the alarm independent from the drawing UI. A broken application import must not silently disable it.
import('./integrity.mjs').catch(() => {
  document.documentElement.dataset.releaseState = 'unavailable';
  for (const el of document.querySelectorAll('#integrity-alert,[data-publication],[data-source-warning]')) {
    el.hidden = false;
    el.textContent = '소스 검증을 시작하지 못했습니다. 현재 파일의 무결성을 확인할 수 없습니다.';
  }
});
