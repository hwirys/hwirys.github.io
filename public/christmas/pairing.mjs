import { AUTHORITY } from './authority.mjs';
import {
  EVENT_ID,
  fields,
  checkPermit,
  permitBody,
  checkSignature,
  digestBody,
  encode,
  validWord,
  validKey,
  validToken,
  signBody,
  deviceBody,
  checkDevice,
} from './registry.mjs';

const p256 = { name: 'ECDSA', namedCurve: 'P-256' };
export const codePattern = /^[0-9]{8}$/;
export const pairBody = ({ kind, key, at, token }) => [EVENT_ID, 'request-browser-v1', kind, key, at, token];
export const matchBody = ({ key, at, code }) => [EVENT_ID, 'match-browser-v1', key, at, code];
export const invitationId = (secret) => digestBody([EVENT_ID, 'invitation-v1', secret]);
export const installBody = ({ id, permit, iv, sealed }) => [
  EVENT_ID,
  'install-once-v1',
  id,
  permitBody(permit),
  permit.signature,
  iv,
  sealed,
];
export const signedRequest = async (message) =>
  fields(message, 'kind key at token signature') &&
  ['request', 'status', 'cancel'].includes(message.kind) &&
  validKey(message.key) &&
  validToken(message.token) &&
  Number.isSafeInteger(message.at) &&
  (await checkSignature(message.key, pairBody(message), message.signature));
export const signedMatch = async (message) =>
  fields(message, 'kind key at code signature') &&
  message.kind === 'match' &&
  validKey(message.key) &&
  typeof message.code === 'string' &&
  codePattern.test(message.code) &&
  Number.isSafeInteger(message.at) &&
  (await checkSignature(message.key, matchBody(message), message.signature));
export async function checkCapsule(data, authority = AUTHORITY) {
  if (
    !fields(data, 'kind id permit iv sealed signature') ||
    data.kind !== 'install' ||
    !validWord(data.id) ||
    !/^[\w-]{16}$/.test(data.iv) ||
    !/^[\w-]{190,245}$/.test(data.sealed) ||
    !(await checkPermit(data.permit, authority)) ||
    !(await checkSignature(authority, installBody(data), data.signature))
  )
    throw Error('승인 링크의 발급 서명을 확인할 수 없습니다.');
}
function decode(text) {
  const raw = Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));
  if (encode(raw) !== text) throw Error('승인 링크를 다시 열어 주세요.');
  return raw;
}
const envelope = (iv, permit) => ({
  name: 'AES-GCM',
  iv: decode(iv),
  additionalData: new TextEncoder().encode(JSON.stringify(permitBody(permit))),
});
const wrappingKey = (secret, use) => crypto.subtle.importKey('raw', decode(secret), 'AES-GCM', false, [use]);

// Only the issuer combines both halves. The mail holds a random fragment, the server holds a sealed, scoped key.
export async function issueInvitation(issued, until, sign) {
  const pair = await crypto.subtle.generateKey(p256, true, ['sign', 'verify']);
  const key = encode(await crypto.subtle.exportKey('spki', pair.publicKey));
  const permit = { key, issued, until };
  permit.signature = await sign(permitBody(permit));
  const secret = encode(crypto.getRandomValues(new Uint8Array(32)));
  const id = await invitationId(secret);
  const iv = encode(crypto.getRandomValues(new Uint8Array(12)));
  const sealed = encode(
    await crypto.subtle.wrapKey('pkcs8', pair.privateKey, await wrappingKey(secret, 'wrapKey'), envelope(iv, permit)),
  );
  const capsule = { kind: 'install', id, permit, iv, sealed };
  capsule.signature = await sign(installBody(capsule));
  return { secret, capsule };
}

export async function unlockInvitation(secret, capsule, authority = AUTHORITY) {
  await checkCapsule(capsule, authority);
  const { permit, iv, sealed, id } = capsule;
  if (id !== (await invitationId(secret))) throw Error('메일에 있는 링크와 발급 기록이 일치하지 않습니다.');
  const signer = await crypto.subtle.unwrapKey(
    'pkcs8',
    decode(sealed),
    await wrappingKey(secret, 'unwrapKey'),
    envelope(iv, permit),
    p256,
    false,
    ['sign'],
  );
  return {
    async match(code, at) {
      if (!codePattern.test(code)) throw Error('숫자 8자리를 입력해 주세요.');
      const query = { kind: 'match', code, at, key: permit.key };
      return { ...query, signature: await signBody(signer, matchBody(query)) };
    },
    async approve({ key, nonce }, at) {
      const grant = { action: 'approve', key, nonce, at, permit };
      grant.signature = await signBody(signer, deviceBody(grant));
      return checkDevice(grant, authority);
    },
  };
}
