const { readFileSync, readdirSync, writeFileSync } = require('node:fs');

function writeInvalid(buffer, offset, first, second) {
  buffer[offset++] = first;
  buffer[offset++] = second;
  buffer[offset++] = 32;
  buffer[offset++] = 73;
  buffer[offset++] = 78;
  buffer[offset++] = 86;
  buffer[offset++] = 65;
  buffer[offset++] = 76;
  buffer[offset++] = 73;
  buffer[offset++] = 68;
  buffer[offset++] = 10;
  return offset;
}

function writeValid(buffer, offset, first, second) {
  buffer[offset++] = first;
  buffer[offset++] = second;
  buffer[offset++] = 32;
  buffer[offset++] = 86;
  buffer[offset++] = 65;
  buffer[offset++] = 76;
  buffer[offset++] = 73;
  buffer[offset++] = 68;
  buffer[offset++] = 10;
  return offset;
}

const inputDir = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const inputNames = readdirSync(inputDir);
let inputName = '';
for (let index = 0; index < inputNames.length; index++) {
  if (inputNames[index].endsWith('.in')) {
    inputName = inputNames[index];
    break;
  }
}

if (inputName !== '') {
  const data = readFileSync(inputDir + '/' + inputName);
  const length = data.length;

  const nextRemainder = new Uint8Array(65536);
  nextRemainder.fill(255);
  for (let state = 0; state < 97; state++) {
    const base = state << 8;
    nextRemainder[base + 32] = state;
    for (let digit = 0; digit < 10; digit++) {
      nextRemainder[base + 48 + digit] = (state * 10 + digit) % 97;
    }
    for (let value = 0; value < 26; value++) {
      const next = (state * 3 + 10 + value) % 97;
      nextRemainder[base + 65 + value] = next;
      nextRemainder[base + 97 + value] = next;
    }
  }

  const compactCount = new Uint8Array(256);
  compactCount.fill(1);
  compactCount[32] = 0;

  let output = Buffer.allocUnsafe(Math.max(4096, length + 256));
  let outputLength = 0;
  let lineStart = 0;

  while (lineStart < length) {
    if (outputLength + 11 > output.length) {
      const grown = Buffer.allocUnsafe(output.length * 2);
      output.copy(grown, 0, 0, outputLength);
      output = grown;
    }

    let lineEnd = data.indexOf(10, lineStart);
    if (lineEnd < 0) lineEnd = length;

    let pos = lineStart;
    while (pos < lineEnd && data[pos] === 32) pos++;

    if (pos >= lineEnd) {
      outputLength = writeInvalid(output, outputLength, 88, 88);
      lineStart = lineEnd + 1;
      continue;
    }

    let first = data[pos++] | 32;
    if (first < 97 || first > 122) {
      outputLength = writeInvalid(output, outputLength, 88, 88);
      lineStart = lineEnd + 1;
      continue;
    }
    first -= 32;

    while (pos < lineEnd && data[pos] === 32) pos++;
    if (pos >= lineEnd) {
      outputLength = writeInvalid(output, outputLength, 88, 88);
      lineStart = lineEnd + 1;
      continue;
    }

    let second = data[pos++] | 32;
    if (second < 97 || second > 122) {
      outputLength = writeInvalid(output, outputLength, 88, 88);
      lineStart = lineEnd + 1;
      continue;
    }
    second -= 32;

    let isValid = false;

    if (lineEnd - lineStart >= 15) {
      while (pos < lineEnd && data[pos] === 32) pos++;
      const check1 = pos < lineEnd ? data[pos++] : 0;
      if (check1 >= 48 && check1 <= 57) {
        while (pos < lineEnd && data[pos] === 32) pos++;
        const check2 = pos < lineEnd ? data[pos++] : 0;
        if (check2 >= 48 && check2 <= 57 && lineEnd - pos >= 11) {
          let rem = 0;
          let compactLength = 4;
          for (; pos < lineEnd; pos++) {
            const byte = data[pos];
            compactLength += compactCount[byte];
            rem = nextRemainder[(rem << 8) | byte];
          }
          if (compactLength >= 15 && compactLength <= 34) {
            rem = nextRemainder[(rem << 8) | first];
            rem = nextRemainder[(rem << 8) | second];
            rem = nextRemainder[(rem << 8) | check1];
            rem = nextRemainder[(rem << 8) | check2];
            isValid = rem === 1;
          }
        }
      }
    }

    outputLength = isValid
      ? writeValid(output, outputLength, first, second)
      : writeInvalid(output, outputLength, first, second);
    lineStart = lineEnd + 1;
  }

  writeFileSync(outputDir + '/' + inputName.slice(0, -3) + '.out', output.subarray(0, outputLength));
}
