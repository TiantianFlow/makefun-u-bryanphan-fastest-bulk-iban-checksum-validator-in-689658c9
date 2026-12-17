import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const entryPath = join(repoRoot, 'main.ts');

function linesOf(text) {
  if (text === '') return [];
  const lines = text.split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  return lines;
}

function upperAscii(text) {
  return text.replace(/[a-z]/g, (char) => char.toUpperCase());
}

function mod97(compact) {
  let remainder = 0;
  const rearranged = compact.slice(4) + compact.slice(0, 4);
  for (const char of rearranged) {
    const code = char.charCodeAt(0);
    if (code >= 48 && code <= 57) {
      remainder = (remainder * 10 + code - 48) % 97;
    } else {
      remainder = (remainder * 100 + code - 55) % 97;
    }
  }
  return remainder;
}

function referenceLine(rawLine) {
  const compact = upperAscii(rawLine.replaceAll(' ', ''));
  if (compact.length < 2) return 'XX INVALID';
  const first = compact.charCodeAt(0);
  const second = compact.charCodeAt(1);
  if (first < 65 || first > 90 || second < 65 || second > 90) return 'XX INVALID';
  const country = compact.slice(0, 2);
  if (compact.length < 15 || compact.length > 34) return `${country} INVALID`;
  if (!/^[A-Z]{2}[0-9]{2}[A-Z0-9]+$/.test(compact)) return `${country} INVALID`;
  return mod97(compact) === 1 ? `${country} VALID` : `${country} INVALID`;
}

function expectedOutput(text) {
  const lines = linesOf(text);
  if (lines.length === 0) return '';
  return lines.map(referenceLine).join('\n') + '\n';
}

function findValidIban(country, check, length) {
  const bbanLength = length - 4;
  for (let seed = 0; seed < 200000; seed++) {
    const bban = String(seed).padStart(bbanLength, '0');
    if (bban.length > bbanLength) break;
    const compact = `${country}${check}${bban}`;
    if (mod97(compact) === 1) return compact;
  }
  throw new Error(`no valid IBAN found for ${country}${check} length ${length}`);
}

function checkDigitsFor(country, bban) {
  for (let value = 0; value < 100; value++) {
    const check = String(value).padStart(2, '0');
    if (mod97(`${country}${check}${bban}`) === 1) return check;
  }
  throw new Error(`no check digits found for ${country} ${bban}`);
}

function runEntry(inputText, id = 'case') {
  const root = mkdtempSync(join(tmpdir(), 'iban-test-'));
  const inputDir = join(root, 'input');
  const outputDir = join(root, 'output');
  mkdirSync(inputDir);
  mkdirSync(outputDir);
  try {
    writeFileSync(join(inputDir, `${id}.in`), inputText, 'utf8');
    const result = spawnSync(process.execPath, [entryPath], {
      cwd: repoRoot,
      encoding: 'utf8',
      env: { ...process.env, MAKEFUN_INPUT_DIR: inputDir, MAKEFUN_OUTPUT_DIR: outputDir },
    });
    if (result.status !== 0) {
      const reason = result.error === undefined ? result.stderr : result.error.message;
      throw new Error(`main.ts exited with status ${result.status} for ${id}: ${reason}`);
    }
    const outputPath = join(outputDir, `${id}.out`);
    assert.equal(existsSync(outputPath), true, `missing output ${id}.out`);
    return readFileSync(outputPath);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function mulberry32(seed) {
  let state = seed >>> 0;
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function randomChars(next, alphabet, count) {
  let out = '';
  for (let i = 0; i < count; i++) out += alphabet[Math.floor(next() * alphabet.length)];
  return out;
}

function insertSpaces(next, text) {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    if (i > 0 && next() < 0.22) out += ' ';
    out += text[i];
  }
  if (next() < 0.35) out = ' '.repeat(Math.floor(next() * 3)) + out;
  if (next() < 0.35) out += ' '.repeat(Math.floor(next() * 3));
  return out;
}

function randomCase(next, text) {
  return text.replace(/[A-Z]/g, (char) => (next() < 0.35 ? char.toLowerCase() : char));
}

function makeRandomInput(seed, count) {
  const next = mulberry32(seed);
  const countries = ['GB', 'DE', 'FR', 'NL', 'XX', 'ZZ'];
  const alnum = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  const noisy = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 -_@[]ÉΔДü';
  const lines = [];
  for (let i = 0; i < count; i++) {
    const mode = Math.floor(next() * 10);
    let line = '';
    if (mode <= 2) {
      const country = countries[Math.floor(next() * countries.length)];
      const length = 15 + Math.floor(next() * 20);
      const bban = randomChars(next, alnum, length - 4);
      const check = checkDigitsFor(country, bban);
      line = `${country}${check}${bban}`;
      if (next() < 0.5) line = insertSpaces(next, line);
      if (next() < 0.5) line = randomCase(next, line);
    } else if (mode <= 4) {
      const country = countries[Math.floor(next() * countries.length)];
      const length = 15 + Math.floor(next() * 20);
      const bban = randomChars(next, alnum, length - 4);
      const check = String(Math.floor(next() * 100)).padStart(2, '0');
      line = `${country}${check}${bban}`;
      if (next() < 0.5) line = insertSpaces(next, line);
    } else if (mode <= 6) {
      const country = countries[Math.floor(next() * countries.length)];
      const length = 15 + Math.floor(next() * 20);
      const bban = randomChars(next, alnum, length - 4);
      const valid = `${country}${checkDigitsFor(country, bban)}${bban}`;
      const cut = Math.floor(next() * 42);
      line = valid.length >= cut ? valid.slice(0, cut) : valid + randomChars(next, alnum, cut - valid.length);
      if (next() < 0.4) line = insertSpaces(next, line);
    } else if (mode === 7) {
      line = randomChars(next, noisy, Math.floor(next() * 48));
    } else if (mode === 8) {
      const country = countries[Math.floor(next() * countries.length)];
      const length = 15 + Math.floor(next() * 20);
      const bban = randomChars(next, alnum, length - 4);
      const valid = `${country}${checkDigitsFor(country, bban)}${bban}`;
      const pos = Math.floor(next() * (valid.length + 1));
      const foreign = ['É', 'Δ', 'Д', 'ü', 'ß'][Math.floor(next() * 5)];
      line = valid.slice(0, pos) + foreign + valid.slice(pos);
      if (next() < 0.4) line = insertSpaces(next, line);
    } else {
      const spaces = Math.floor(next() * 5);
      line = ' '.repeat(spaces) + randomChars(next, ' -_1@\t', Math.floor(next() * 8));
    }
    lines.push(line);
  }
  return lines.join('\n') + '\n';
}

const valid15 = findValidIban('XX', '00', 15);
const valid34 = findValidIban('XX', '00', 34);
const lowerBoundary = 'GB82WEST12345698765432';

const edgeLines = [
  lowerBoundary,
  'gb82west12345698765432',
  'Gb82wEsT12345698765432',
  '  gb82  west 1234 5698 7654 32  ',
  'GB 8 2 W E S T 1 2 3 4 5 6 9 8 7 6 5 4 3 2',
  'GB83WEST12345698765432',
  valid15,
  valid15.slice(0, 14),
  valid34,
  `${valid34}0`,
  `${lowerBoundary.slice(0, 2)}  ${lowerBoundary.slice(2)}`,
  '',
  ' ',
  '   ',
  '\t',
  'A',
  'AB',
  'A B',
  '  GB',
  '1GB82WEST12345698765432',
  'G1B82WEST12345698765432',
  'GB82-WEST-12345698765432',
  'G[B82WEST12345698765432',
  'GB82WEST1234569876543@',
  'GB82_WEST_12345698765432',
  'ÉB82WEST12345698765432',
  'GÉ82WEST12345698765432',
  'ДB82WEST12345698765432',
  `GB82WEST1234569876543ü`,
  `GB82WEST1234569876543Δ`,
  'GB\uFEFF82WEST12345698765432',
  `\uFEFF${lowerBoundary}`,
  `${valid34} `,
  ` ${valid34} `,
];

for (const check of ['00', '01', '02', '97', '98', '99']) {
  edgeLines.push(findValidIban('XX', check, 15));
  edgeLines.push(findValidIban('ZZ', check, 34));
}
edgeLines.push(findValidIban('XX', '00', 15).replace(/^XX\d{2}/, 'XXAA'));
edgeLines.push(findValidIban('XX', '00', 15).replace(/^XX\d{2}/, 'XX9A'));

const edgeInput = edgeLines.join('\n') + '\n';
const edgeActual = runEntry(edgeInput, 'edges').toString('utf8');
assert.equal(edgeActual, expectedOutput(edgeInput), 'deterministic edge cases mismatch');
console.log(`PASS edges (${edgeLines.length} lines)`);

const emptyActual = runEntry('', 'empty');
assert.equal(emptyActual.length, 0, 'empty input must produce an empty output file');
console.log('PASS empty file');

const noTrailingLf = 'GB82WEST12345698765432\n   \nGB83WEST12345698765432';
const noTrailingLfActual = runEntry(noTrailingLf, 'no-lf').toString('utf8');
assert.equal(noTrailingLfActual, expectedOutput(noTrailingLf), 'no trailing LF mismatch');
console.log('PASS missing trailing LF');

const randomInput = makeRandomInput(0x1b4a9c3d, 5000);
const randomActual = runEntry(randomInput, 'random').toString('utf8');
assert.equal(randomActual, expectedOutput(randomInput), 'random differential mismatch');
console.log('PASS random differential (5000 lines)');

let kitArg = process.env.MAKEFUN_KIT ?? null;
for (let i = 2; i < process.argv.length; i++) {
  if (process.argv[i] === '--kit' && process.argv[i + 1] !== undefined) kitArg = process.argv[++i];
}

if (kitArg === null) {
  console.log('SKIP kit examples (set MAKEFUN_KIT or pass --kit <dir>)');
} else {
  const kitRoot = resolve(kitArg);
  const kitInputDir = join(kitRoot, 'examples', 'input');
  const kitReferenceDir = join(kitRoot, 'examples', 'reference');
  const names = readdirSync(kitInputDir).filter((name) => name.endsWith('.in')).sort();
  assert.ok(names.length > 0, `no .in examples found under ${kitInputDir}`);
  for (const name of names) {
    const id = name.slice(0, -3);
    const input = readFileSync(join(kitInputDir, name), 'utf8');
    const expected = readFileSync(join(kitReferenceDir, `${id}.out`));
    const actual = runEntry(input, id);
    assert.deepEqual(actual, expected, `kit example ${id} mismatch`);
    console.log(`PASS kit example ${id} (${linesOf(input).length} lines)`);
  }
}

console.log('ALL TESTS PASSED');
