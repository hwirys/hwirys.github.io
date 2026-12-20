import { MIXED } from './beacon.mjs';
import { mixedWord, DEVICE, PRACTICE } from './uniform.mjs';
import { rangesAt } from './live.mjs';

// The intermediate integers fit on an eight-digit calculator. Divide by subtraction of the integer multiple.
export function longDivision(value, n) {
  if (typeof value !== 'bigint' || value < 0n || !Number.isSafeInteger(n) || n < 1 || n > 10000000)
    throw Error('계산할 정수와 분모를 확인하세요.');
  const width = Math.min(4, 8 - String(n - 1).length);
  const digits = value.toString();
  let i = 0,
    remainder = 0;
  const steps = [];
  while (i < digits.length) {
    const end = i + (i ? width : digits.length % width || width);
    const part = digits.slice(i, end);
    const current = remainder * 10 ** part.length + Number(part);
    const quotient = Math.floor(current / n);
    const next = current - quotient * n;
    steps.push({ part, current, quotient, next, previous: remainder });
    remainder = next;
    i = end;
  }
  if (BigInt(remainder) !== value % BigInt(n)) throw Error('긴 나눗셈이 일치하지 않습니다.');
  return steps;
}
export function breakdown(record, rank) {
  const w = record.winners[rank - 1],
    k6 = record.algorithm === MIXED;
  if (!w || (!k6 && ![DEVICE, PRACTICE].includes(record.algorithm))) return null;
  const n = BigInt(w.remaining),
    bits = k6 ? 160 : 256;
  const M = 1n << BigInt(bits),
    q = M / n,
    r = M % n,
    limit = q * n;
  const range = rangesAt(record, rank).find((row) => row.name === w.name);
  const parts = k6
    ? [w.pulse, ...(w.pulse.extra ?? [])].map((p) => ({ ...mixedWord(p, rank), round: p.round }))
    : [{ word: BigInt('0x' + w.nonce) }];
  for (const [i, p] of parts.entries()) {
    if (p.word < 0n || p.word >= M || p.word < limit !== (i === parts.length - 1))
      throw Error('허용 구간 또는 재시도 순서가 다릅니다.');
  }
  const { local, drand, word: x } = parts.at(-1);
  const steps = longDivision(x, w.remaining);
  const rest = steps.at(-1).next,
    number = rest + 1;
  if (
    number !== w.ball ||
    !range ||
    number < range.start ||
    number > range.end ||
    range.end - range.start + 1 !== w.tickets
  )
    throw Error('검산한 공 번호가 배정 구간과 다릅니다.');
  const python = ['N = ' + n, 'M = 2**' + bits, 'q, r = divmod(M, N)'];
  if (k6) {
    python.push(
      'from operator import xor',
      'pairs = [' + parts.map((p) => '(0x' + p.local + ', 0x' + p.drand + ')').join(', ') + ']',
      'for A, B in pairs:',
      '    X = xor(A, B)',
      '    if X < q*N:',
      '        break',
      '    print("reject", X)',
    );
  } else python.push('X = 0x' + w.nonce);
  python.push('assert 0 <= X < q*N', 'd, t = divmod(X, N)', 'print(X, q*N, d, t, t+1, sep="\\n")');
  const wolfram =
    'Mod[' + (k6 ? 'BitXor[' + BigInt('0x' + local) + ',' + BigInt('0x' + drand) + ']' : x) + ',' + n + ']+1';
  const query = '(' + x + ' mod ' + n + ') + 1';
  const external = 'https://www.wolframalpha.com/input?i=' + encodeURIComponent(query);
  return {
    w,
    k6,
    x,
    n,
    q,
    r,
    M,
    bits,
    limit,
    parts,
    rest,
    steps,
    number,
    range,
    python: python.join('\n'),
    wolfram,
    external,
  };
}
const tag = (kind, body) => {
  const el = document.createElement(kind);
  el.textContent = String(body);
  return el;
};
const link = (url, label) => {
  const a = tag('a', label);
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  a.href = url;
  return a;
};
function section(root, label) {
  const el = document.createElement('details');
  el.append(tag('summary', label));
  root.append(el);
  return el;
}
function formula(el, body) {
  const field = tag('pre', body);
  const btn = tag('button', '식 복사');
  btn.type = 'button';
  btn.onclick = async () => {
    try {
      await navigator.clipboard.writeText(body);
      btn.textContent = '복사 완료';
    } catch {
      const selection = window.getSelection();
      selection.selectAllChildren(field);
      btn.textContent = '선택한 식 복사';
    }
  };
  el.append(field, btn);
}
export function renderCalculation(target, record, rank) {
  target.replaceChildren();
  const v = breakdown(record, rank);
  target.hidden = !v;
  if (!v) return;
  const { w, k6, x, n, q, r, M, bits, limit, parts, rest, steps, number, range, python, wolfram, external } = v;
  const how = section(target, '1. 원본에서 정수 X 구하기');
  if (k6)
    how.append(
      tag(
        'p',
        '0부터 세면 NIST localRandomValue의 ' +
          (rank - 1) * 40 +
          '번째부터 ' +
          (rank * 40 - 1) +
          '번째까지, drand randomness의 맨 앞 40글자를 씁니다. 한 글자는 16진수 한 자리입니다.',
      ),
    );
  else how.append(tag('p', '이 회차에 기록된 256비트 난수를 큰 자리부터 읽습니다.'));
  for (const [i, p] of parts.entries()) {
    if (k6) {
      const hex = p.word.toString(16).padStart(40, '0');
      how.append(
        tag('p', '#' + p.round + ' 회차, ' + (i === parts.length - 1 ? '채택' : '범위 밖으로 제외')),
        tag('pre', 'A    ' + p.local + '\nB    ' + p.drand + '\nXOR  ' + hex),
      );
      const binary = (d) => parseInt(d, 16).toString(2).padStart(4, '0');
      how.append(
        tag(
          'p',
          'XOR는 두 비트가 다르면 1, 같으면 0입니다. 첫 자리 ' +
            p.local[0] +
            '와 ' +
            p.drand[0] +
            '를 예로 들면 ' +
            binary(p.local[0]) +
            ' XOR ' +
            binary(p.drand[0]) +
            ' = ' +
            binary(hex[0]) +
            '이므로 ' +
            hex[0] +
            '입니다.',
        ),
      );
      how.append(
        tag('p', '공학용 계산기의 HEX 모드에서 왼쪽부터 4자리씩 XOR한 뒤 차례대로 이어 붙이면 됩니다.'),
        tag(
          'pre',
          hex
            .match(/.{4}/g)
            .map(
              (group, j) => p.local.slice(j * 4, j * 4 + 4) + ' XOR ' + p.drand.slice(j * 4, j * 4 + 4) + ' = ' + group,
            )
            .join('\n'),
        ),
      );
    } else how.append(tag('pre', '16진수 ' + w.nonce));
    how.append(tag('pre', '10진수 X = ' + p.word));
  }
  const limitBox = section(target, '2. 이 값을 써도 되는지 확인하기');
  limitBox.append(
    tag('p', 'M을 팀의 공 수 N으로 나누면 몫은 q, 나머지는 r입니다. 0부터 q × N 바로 앞까지만 씁니다.'),
    tag('pre', 'M = 2^' + bits + ' = ' + M + '\nN = ' + n + '\nq = ' + q + '\nr = ' + r + '\nL = q × N = ' + limit),
    tag('p', 'X가 L보다 작아 채택했습니다. X가 L 이상이면 이 회차로 당첨자를 정하지 않습니다.'),
  );
  const hand = section(target, '3. 일반 계산기로 나머지 구하기');
  hand.append(
    tag(
      'p',
      '긴 수를 한 번에 입력하면 끝자리가 반올림될 수 있습니다. 아래처럼 끊어 왼쪽부터 계산하면 8자리 계산기로도 됩니다.',
    ),
    tag('pre', steps.map((s) => s.part).join(' ')),
    tag(
      'p',
      '앞에서 나온 나머지 뒤에 다음 묶음을 그대로 붙입니다. 새 수를 ' +
        n +
        '로 나눈 몫의 정수 부분만 남겨 ' +
        n +
        '를 곱한 뒤 새 수에서 뺍니다. 맨 앞의 0도 자릿수에 포함합니다.',
    ),
  );
  const table = document.createElement('table');
  const row = (name, ...cells) => {
    const tr = document.createElement('tr');
    tr.append(...cells.map((t) => tag(name, t)));
    table.append(tr);
  };
  row('th', '덧붙일 수', '나눌 수 − 몫 × 공 수', '나머지');
  for (const s of steps) row('td', s.part, s.current + ' − ' + s.quotient + ' × ' + n, s.next);
  hand.append(
    table,
    tag('pre', 'X = ' + x + '\n  = ' + x / n + ' × ' + n + ' + ' + rest),
    tag('p', '마지막 나머지에 1을 더합니다. ' + rest + ' + 1 = ' + number + '번입니다.'),
  );
  const ext = section(target, '4. 외부 계산기로 같은 식 계산하기');
  ext.append(
    tag('p', 'Wolfram|Alpha에서 나머지와 공 번호를 계산하는 식입니다. 링크에는 X와 N만 들어갑니다.'),
    link(external, 'Wolfram|Alpha에서 계산'),
    tag(
      'p',
      'Wolfram 언어로 원래 입력부터 계산하는 식입니다. ' +
        (k6 ? 'BitXor가 두 입력을 결합합니다. ' : '') +
        'Mod는 나머지를 구합니다.',
    ),
  );
  formula(ext, wolfram);
  ext.append(
    tag(
      'p',
      'SageMathCell의 언어를 Python으로 선택하고 아래 식을 실행하면 X, 한계 L, 몫, 나머지, 당첨 번호가 차례로 나옵니다.',
    ),
    link('https://sagecell.sagemath.org/', 'SageMathCell 열기'),
  );
  formula(ext, python);
  target.append(
    tag(
      'p',
      '배정 구간은 앞사람의 공 ' +
        (range.start - 1) +
        '개에 ' +
        w.name +
        ' 님의 공 ' +
        w.tickets +
        '개를 이어서 ' +
        range.start +
        '번부터 ' +
        range.end +
        '번까지입니다. 당첨 확률은 ' +
        w.tickets +
        ' / ' +
        n +
        '입니다.',
    ),
  );
}
