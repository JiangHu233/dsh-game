// 测试脚本：用 esbuild 把 tests/*.test.ts 逐个转译为独立 ESM 文件后以 node 执行。
// 测试内使用 node:test + node:assert（Node 18+ 内置，无需测试框架依赖）。
import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, rmSync } from 'node:fs';

const buildDir = '.build/test';
rmSync(buildDir, { recursive: true, force: true });
mkdirSync(buildDir, { recursive: true });

const files = readdirSync('tests').filter((f) => f.endsWith('.test.ts')).sort();
if (!files.length) {
  console.log('(no tests)');
  process.exit(0);
}

let failed = 0;
for (const f of files) {
  const out = `${buildDir}/${f.replace(/\.ts$/, '.mjs')}`;
  await build({
    entryPoints: [`tests/${f}`],
    outfile: out,
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node18',
    sourcemap: 'inline',
    logLevel: 'silent',
  });
  console.log(`\n=== ${f} ===`);
  const r = spawnSync(process.execPath, [out], { stdio: 'inherit' });
  if (r.status !== 0) failed += 1;
}

if (failed) {
  console.error(`\n${failed} 个测试文件失败`);
  process.exit(1);
}
console.log(`\n全部通过（${files.length} 个文件）`);
