// 构建脚本：把 src/ 打包成宿主要求的形态。
//  - Host 半  src/host/index.ts   -> lib/index.js   （ESM，运行时依赖外置）
//  - Client 半 src/client/index.ts -> lib/client.js （CJS bundle，包成 __ModuleLoader__ 注册格式，react 外置）
//
// 宿主约束（docs/04-dsh-research.md）：
//  - exports["./client"] 指向的文件被宿主当作“已构建的单文件 bundle”原样读取；
//  - bundle 内 require() 只允许解析宿主共享模块（当前仅 react），其余一律被
//    “bundle purity gate”拒绝 —— 构建末尾的纯度检查会扫描产物强制这一点。
import { build } from 'esbuild';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';

const watch = process.argv.includes('--watch');
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
mkdirSync('lib', { recursive: true });

/** Client bundle 的宿主注册包裹：与官方 bundle 同形（factory(require) + CJS module 面）。 */
function clientWrapper(pkgName) {
  return {
    banner: `window.__ModuleLoader__.load({\n  id: ${JSON.stringify(pkgName)},\n  factory(require) {\n    var module = { exports: {} };\n    var exports = module.exports;\n`,
    footer: `\n    return module.exports;\n  }\n});\n`,
  };
}

/** 纯度检查：产物中 require("...") 的集合必须 ⊆ 允许表（当前仅 react）。 */
function checkClientPurity(path) {
  const text = readFileSync(path, 'utf8');
  const specs = new Set();
  const re = /\brequire\s*\(\s*["']([^"']+)["']\s*\)/g;
  let m;
  while ((m = re.exec(text))) specs.add(m[1]);
  const allowed = new Set(['react']);
  const illegal = [...specs].filter((s) => !allowed.has(s));
  if (illegal.length) {
    console.error(`[purity] lib/client.js 引用了宿主不提供的模块: ${illegal.join(', ')}`);
    process.exit(1);
  }
  console.log(`[purity] lib/client.js OK（external: ${[...specs].join(', ') || '无'}）`);
}

async function buildHost() {
  const options = {
    entryPoints: ['src/host/index.ts'],
    outfile: 'lib/index.js',
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node18',
    packages: 'external',
    sourcemap: true,
    logLevel: 'info',
  };
  if (watch) {
    const ctx = await build({ ...options, write: false });
    // watch 模式下 rebuild 事件由 esbuild 打印；进程保持存活
    console.log('[build] host watch 模式（Ctrl+C 退出）');
    await new Promise(() => {});
  } else {
    await build(options);
  }
}

async function buildClient() {
  const wrapper = clientWrapper(pkg.name);
  const options = {
    entryPoints: ['src/client/index.ts'],
    outfile: 'lib/client.js',
    bundle: true,
    format: 'cjs',
    platform: 'browser',
    target: 'es2020',
    external: ['react'],
    banner: { js: wrapper.banner },
    footer: { js: wrapper.footer },
    sourcemap: true,
    logLevel: 'info',
  };
  if (watch) {
    const ctx = await build({ ...options, write: false });
    console.log('[build] client watch 模式（Ctrl+C 退出）');
    await new Promise(() => {});
  } else {
    await build(options);
    checkClientPurity('lib/client.js');
  }
}

if (existsSync('src/host/index.ts')) await buildHost();
else console.log('[build] 跳过 host 半（src/host/index.ts 不存在）');

if (existsSync('src/client/index.ts')) await buildClient();
else console.log('[build] 跳过 client 半（src/client/index.ts 不存在）');

if (!existsSync('src/host/index.ts') && !existsSync('src/client/index.ts')) {
  console.log('[build] 没有可构建的入口（仅有 src/shared 时属正常）');
}
