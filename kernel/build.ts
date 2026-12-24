// Compiles kernel.ts and stores it as text, so that every worker, test and page can start it at once.
import { execFileSync } from 'node:child_process';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';

const here = import.meta.dirname;
const out = `${here}/kernel.wasm`;
execFileSync('npx', ['asc', `${here}/kernel.ts`, '-o', out, '-Ospeed', '--noAssert', '--runtime', 'stub', '--enable', 'simd', '--initialMemory', '64'], { stdio: 'inherit' });
const bytes = readFileSync(out);
rmSync(out);
writeFileSync(`${here}/../src/train/kernelBytes.ts`, `// Made by kernel/build.ts from kernel/kernel.ts. Do not edit.\nexport const KERNEL =\n  '${bytes.toString('base64')}';\n`);
console.log(`${bytes.length} bytes`);
