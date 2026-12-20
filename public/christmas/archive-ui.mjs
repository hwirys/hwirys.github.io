import { MIXED, watchCode } from './beacon.mjs';
import { connected, readOfficial } from './registry-client.mjs';
import { snapshot } from './snapshot.mjs';
import { inspectArchive } from './archive.mjs';

export async function saveArchive(button, original, state) {
  const result = structuredClone(original);
  const label = button.textContent;
  button.disabled = true;
  button.textContent = '검산 중';
  try {
    const { template } = await import('./vendor/archive.mjs');
    const bundle = { result };
    if (connected && result.algorithm === MIXED) {
      const { book, log } = state ?? (await readOfficial());
      if (book.first?.code === watchCode(result)) bundle.official = { snapshot, log };
    }
    await inspectArchive(bundle);
    const data = JSON.stringify(bundle).replaceAll('<', '\\u003c');
    const html = template.replace('KURONE_INERT_RECORD', () => data);
    const href = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = href;
    a.download = 'kurone-' + result.proof.slice(0, 12) + '-verify.html';
    a.click();
    setTimeout(() => URL.revokeObjectURL(href), 5000);
    button.textContent = label;
  } catch (e) {
    button.title = e.message;
    button.textContent = '보관 실패, 다시 시도';
  } finally {
    button.disabled = false;
  }
}
