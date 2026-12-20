// The fragment is never sent with HTTP requests or stored in the page's persistent storage.
let secret = location.hash.slice(1);
history.replaceState(null, '', location.pathname);
const $ = (name) => document.getElementById(name);
const panel = document.querySelector('main');
let pending,
  invitation,
  api,
  requireCheckedVersion,
  offset = 0;
const clock = () => Math.round(performance.now() + offset);
function problem(text = '') {
  $('problem').hidden = !text;
  $('problem').textContent = text;
}
function edit() {
  pending = null;
  problem();
  panel.dataset.delivery = 'waiting';
  $('heading').textContent = '방송 기기 승인';
  $('guide').textContent = '방송인이 ‘승인 요청’을 누르면 번호가 떠요. 직접 전달받은 8자리를 입력해 주세요.';
  $('entry').hidden = false;
  $('preview').hidden = true;
  $('code').value = '';
  $('matched').textContent = '';
}
async function open() {
  $('retry').hidden = true;
  problem();
  try {
    const [{ stationCat }, pairing, transport, integrity] = await Promise.all([
      import('../village.mjs'),
      import('../pairing.mjs'),
      import('../transport.mjs'),
      import('../integrity.mjs'),
    ]);
    stationCat(panel.querySelector('canvas').getContext('2d'), 0, 0);
    if (!/^[\w-]{43}$/.test(secret)) throw Error('받은 메일의 승인 링크를 다시 열어 주세요.');
    api = transport.api;
    requireCheckedVersion = integrity.requireCheckedVersion;
    const id = await pairing.invitationId(secret);
    const { capsule, now } = await api('pair', { kind: 'open', id });
    offset = now - performance.now();
    invitation = await pairing.unlockInvitation(secret, capsule);
    secret = '';
    edit();
  } catch (error) {
    $('guide').textContent = '링크를 확인하지 못했어요.';
    problem(error.message);
    $('retry').hidden = !secret;
  }
}
$('retry').onclick = open;
$('back').onclick = () => {
  edit();
  $('code').focus();
};
$('entry').onsubmit = async (event) => {
  event.preventDefault();
  if (!invitation || $('match').disabled) return;
  problem();
  const code = $('code').value.normalize('NFKC').replace(/[\s-]/g, '');
  if (!/^[0-9]{8}$/.test(code)) {
    problem('숫자 8자리를 입력해 주세요.');
    return;
  }
  $('match').disabled = $('code').disabled = true;
  try {
    const query = await invitation.match(code, clock());
    const row = await api('pair', query);
    if (
      row.code !== code ||
      !Number.isSafeInteger(row.now) ||
      !Number.isSafeInteger(row.until) ||
      row.until <= row.now ||
      row.until > row.now + 600000
    )
      throw Error('방송 화면과 요청 번호가 다릅니다.');
    offset = row.now - performance.now();
    pending = row;
    $('entry').hidden = true;
    $('preview').hidden = false;
    $('matched').textContent = code.slice(0, 4) + ' ' + code.slice(4);
    $('expires').textContent = '한국 시간 ' + new Date(row.until + 32400000).toISOString().slice(11, 19) + '까지';
    $('heading').textContent = '같은 번호인가요?';
    $('guide').textContent =
      '방송인의 화면과 한 번 더 맞춰 보세요. 승인하면 이 브라우저에서 공식 추첨을 예약할 수 있어요.';
  } catch (error) {
    problem(error.message);
  } finally {
    $('match').disabled = $('code').disabled = false;
  }
};
$('confirm').onclick = async () => {
  if (!pending || !invitation || $('confirm').disabled) return;
  const row = pending;
  $('back').disabled = $('confirm').disabled = true;
  $('confirm').textContent = '공개 코드와 승인 요청 확인 중...';
  problem();
  try {
    await requireCheckedVersion();
    if (clock() >= row.until) {
      edit();
      throw Error('요청 시간이 지났어요. 방송인에게 새 번호를 받아 주세요.');
    }
    const grant = await invitation.approve(row, clock());
    const result = await api('pair', { kind: 'confirm', grant });
    if (result.action !== 'approve' || result.nonce !== row.nonce) throw Error('승인 결과를 확인할 수 없습니다.');
    pending = invitation = null;
    $('preview').hidden = $('privacy').hidden = true;
    $('matched').textContent = $('code').value = '';
    $('heading').textContent = '승인 완료!';
    panel.dataset.delivery = 'approve';
    $('guide').textContent =
      '방송인 화면에 곧 승인 완료가 떠요. 추첨 예약은 방송인이 직접 진행합니다. 이 창은 닫아도 돼요.';
  } catch (error) {
    problem(error.message);
  } finally {
    $('back').disabled = $('confirm').disabled = false;
    $('confirm').textContent = '이 기기 승인';
  }
};
open();
