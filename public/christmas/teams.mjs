// Lane numbers are part of published proofs. Preserve old CSV aliases when changing the display names.
export const TEAM_NAMES = Object.freeze(['쿠로네 언니', '쿠챠밍', '세키오']);
const oldNames = ['루돌프', '눈꽃', '트리'];

export function teamIndex(field) {
  const key = field
    .normalize('NFC')
    .replace(/\s/g, '')
    .replace(/팀$/, '')
    .replace(/^\[([^\]]+)\]$/, '$1');
  return TEAM_NAMES.findIndex(
    (name, i) => key === String(i + 1) || key === name.replaceAll(' ', '') || key === oldNames[i],
  );
}
