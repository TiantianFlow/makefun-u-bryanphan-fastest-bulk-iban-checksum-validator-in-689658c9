const { readFileSync, readdirSync, writeFileSync } = require('node:fs');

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

  const nextRemainder = new Uint8Array(98 * 256);
  nextRemainder.fill(97);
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

    let outFirst = 88;
    let outSecond = 88;
    let isValid = false;
    let pos = lineStart;

    while (pos < lineEnd && data[pos] === 32) pos++;
    if (pos < lineEnd) {
      let first = data[pos++] | 32;
      if (first >= 97 && first <= 122) {
        first -= 32;
        while (pos < lineEnd && data[pos] === 32) pos++;
        if (pos < lineEnd) {
          let second = data[pos++] | 32;
          if (second >= 97 && second <= 122) {
            second -= 32;
            outFirst = first;
            outSecond = second;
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
                    if (byte !== 32) compactLength++;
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
          }
        }
      }
    }

    output[outputLength++] = outFirst;
    output[outputLength++] = outSecond;
    output[outputLength++] = 32;
    if (isValid) {
      output[outputLength++] = 86;
      output[outputLength++] = 65;
      output[outputLength++] = 76;
      output[outputLength++] = 73;
      output[outputLength++] = 68;
      output[outputLength++] = 10;
    } else {
      output[outputLength++] = 73;
      output[outputLength++] = 78;
      output[outputLength++] = 86;
      output[outputLength++] = 65;
      output[outputLength++] = 76;
      output[outputLength++] = 73;
      output[outputLength++] = 68;
      output[outputLength++] = 10;
    }
    lineStart = lineEnd + 1;
  }

  writeFileSync(outputDir + '/' + inputName.slice(0, -3) + '.out', output.subarray(0, outputLength));
}
