import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const entryPath = join(repoRoot, 'main.ts');

function parseArgs(argv) {
  const options = { input: null, reference: null, id: 'bench', runs: 15, warmup: 2 };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--input' && argv[i + 1] !== undefined) options.input = argv[++i];
    else if (argv[i] === '--reference' && argv[i + 1] !== undefined) options.reference = argv[++i];
    else if (argv[i] === '--id' && argv[i + 1] !== undefined) options.id = argv[++i];
    else if (argv[i] === '--runs' && argv[i + 1] !== undefined) options.runs = Number(argv[++i]);
    else if (argv[i] === '--warmup' && argv[i + 1] !== undefined) options.warmup = Number(argv[++i]);
  }
  if (!Number.isInteger(options.runs) || options.runs < 1) throw new Error('--runs must be a positive integer');
  if (!Number.isInteger(options.warmup) || options.warmup < 0) throw new Error('--warmup must be a non-negative integer');
  return options;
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

function generateWorkload(filePath, lines = 30000) {
  const next = mulberry32(0x51a7c0de);
  const alnum = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  const out = [];
  for (let i = 0; i < lines; i++) {
    const mode = i % 8;
    const length = 15 + Math.floor(next() * 20);
    let compact = '';
    if (mode < 4) {
      compact = 'GB82' + Array.from({ length: length - 4 }, () => alnum[Math.floor(next() * alnum.length)]).join('');
    } else if (mode < 6) {
      compact = 'XX' + String(Math.floor(next() * 100)).padStart(2, '0') + Array.from({ length: length - 4 }, () => alnum[Math.floor(next() * alnum.length)]).join('');
    } else if (mode === 6) {
      compact = '  gb82 ' + Array.from({ length: Math.max(0, length - 4) }, () => alnum[Math.floor(next() * alnum.length)]).join('');
    } else {
      compact = '12345';
    }
    if (mode === 1 || mode === 4) {
      compact = compact.replace(/(.{4})/g, '$1 ').trim();
    }
    out.push(compact);
  }
  writeFileSync(filePath, out.join('\n') + '\n');
}

function parseCpuMicros(stdout) {
  const lines = stdout.trim().split('\n');
  const value = Number(lines[lines.length - 1]);
  if (!Number.isFinite(value)) throw new Error(`could not parse CPU time from ${JSON.stringify(stdout)}`);
  return value;
}

function stats(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const percentile = (p) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
  return { median: percentile(0.5), mean, min: sorted[0], p90: percentile(0.9), max: sorted[sorted.length - 1] };
}

function format(value) {
  return `${value.toFixed(2)}ms`;
}

const options = parseArgs(process.argv.slice(2));
const root = mkdtempSync(join(tmpdir(), 'iban-bench-'));
const inputDir = join(root, 'input');
const mainOutputDir = join(root, 'out-main');
const nullOutputDir = join(root, 'out-null');
mkdirSync(inputDir);
mkdirSync(mainOutputDir);
mkdirSync(nullOutputDir);

try {
  const inputPath = join(inputDir, `${options.id}.in`);
  if (options.input !== null) {
    copyFileSync(resolve(options.input), inputPath);
  } else {
    generateWorkload(inputPath);
  }

  const entrySource = readFileSync(entryPath, 'utf8');
  const usageFile = join(root, 'usage.txt');
  const usageWrite = `require('node:fs').writeFileSync(process.env.MAKEFUN_USAGE_FILE, String(__usage.userCPUTime + __usage.systemCPUTime));\n`;
  const mainScript = join(root, 'main.inst.ts');
  writeFileSync(
    mainScript,
    `${entrySource}\nconst __usage = process.resourceUsage();\n${usageWrite}`,
    'utf8',
  );

  const nullScript = join(root, 'null.inst.ts');
  writeFileSync(
    nullScript,
    `const { readdirSync, writeFileSync } = require('node:fs');\n` +
      `const inputDir = process.env.MAKEFUN_INPUT_DIR ?? '/input';\n` +
      `const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';\n` +
      `for (const name of readdirSync(inputDir)) {\n` +
      `  if (name.endsWith('.in')) writeFileSync(outputDir + '/' + name.slice(0, -3) + '.out', '');\n` +
      `}\n` +
      `const __usage = process.resourceUsage();\n` +
      usageWrite,
    'utf8',
  );

  function run(script, outputDir) {
    rmSync(usageFile, { force: true });
    const result = spawnSync(process.execPath, [script], {
      cwd: repoRoot,
      encoding: 'utf8',
      env: { ...process.env, MAKEFUN_INPUT_DIR: inputDir, MAKEFUN_OUTPUT_DIR: outputDir, MAKEFUN_USAGE_FILE: usageFile },
    });
    if (result.status !== 0) {
      const reason = result.error === undefined ? result.stderr : result.error.message;
      throw new Error(`benchmark process failed: status=${result.status} signal=${result.signal} ${reason}`);
    }
    return parseCpuMicros(readFileSync(usageFile, 'utf8')) / 1000;
  }

  for (let i = 0; i < options.warmup; i++) {
    run(mainScript, mainOutputDir);
    run(nullScript, nullOutputDir);
  }

  const inputBytes = readFileSync(inputPath);
  const inputLineCount = inputBytes.length === 0 ? 0 : inputBytes.reduce((count, byte) => count + (byte === 10 ? 1 : 0), 0) + (inputBytes[inputBytes.length - 1] === 10 ? 0 : 1);
  const mainOut = readFileSync(join(mainOutputDir, `${options.id}.out`));
  if (options.reference !== null) {
    const expected = readFileSync(resolve(options.reference));
    if (!mainOut.equals(expected)) throw new Error('output does not match --reference');
  } else {
    const outputLines = mainOut.reduce((count, byte) => count + (byte === 10 ? 1 : 0), 0);
    if (outputLines !== inputLineCount) throw new Error(`output line count ${outputLines} != input line count ${inputLineCount}`);
  }

  const mainTimes = [];
  const nullTimes = [];
  const netTimes = [];
  for (let i = 0; i < options.runs; i++) {
    if (i % 2 === 0) {
      const main = run(mainScript, mainOutputDir);
      const control = run(nullScript, nullOutputDir);
      mainTimes.push(main);
      nullTimes.push(control);
      netTimes.push(main - control);
    } else {
      const control = run(nullScript, nullOutputDir);
      const main = run(mainScript, mainOutputDir);
      mainTimes.push(main);
      nullTimes.push(control);
      netTimes.push(main - control);
    }
  }

  const mainStats = stats(mainTimes);
  const nullStats = stats(nullTimes);
  const netStats = stats(netTimes);
  const inputSize = inputBytes.length;
  const outputSize = mainOut.length;
  const lineCount = inputLineCount;

  console.log(`input=${options.id} lines=${lineCount} bytes=${inputSize} output_bytes=${outputSize}`);
  console.log(`main  median=${format(mainStats.median)} mean=${format(mainStats.mean)} min=${format(mainStats.min)} p90=${format(mainStats.p90)}`);
  console.log(`null  median=${format(nullStats.median)} mean=${format(nullStats.mean)} min=${format(nullStats.min)} p90=${format(nullStats.p90)}`);
  console.log(`net   median=${format(netStats.median)} mean=${format(netStats.mean)} p90=${format(netStats.p90)} over ${options.runs} runs`);
} finally {
  rmSync(root, { recursive: true, force: true });
}
