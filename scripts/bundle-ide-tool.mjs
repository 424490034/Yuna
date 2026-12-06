// info IDE 工具 worker 打包脚本：staging(build/ide) → bun add 依赖 → bun build --target=bun → natives 拷贝 → 握手自检
// info 产物 build/ide/dist/ide-tool-worker.js + dist/node_modules/{pi-natives,pi-natives-win32-x64}
// info electron-builder 经 package.json extraResources 将 dist/ 拷入安装目录 omp/
// info 用法：node scripts/bundle-ide-tool.mjs

import { spawn, spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveEngineVersion } from './lib/engine-version.mjs';
import {
  replaceWorkerNatives,
  resolveWorkerExternalArgs,
  validateInternalNatives,
} from './lib/native-alias-core.ts';

// info 仓库根目录（脚本位于 scripts/ 下）
const appRoot = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '..');

// info staging 与源码路径
const staging = path.join(appRoot, 'build', 'ide');
const distDir = path.join(staging, 'dist');
const sourceAiDir = path.join(appRoot, 'src', 'main', 'utils', 'ai');
const sourceRelayV2Dir = path.join(
  appRoot,
  'src',
  'main',
  'utils',
  'aiRuntime',
  'ide',
  'browser',
  'v2',
);
const stagingAiDir = path.join(staging, 'src', 'main', 'utils', 'ai');
const stagingRelayV2Dir = path.join(
  staging,
  'src',
  'main',
  'utils',
  'aiRuntime',
  'ide',
  'browser',
  'v2',
);
const stagingWorkerEntry = 'src/main/utils/ai/tools/ide/worker/ideToolWorker.ts';
const stagingTabWorkerEntry = 'src/main/utils/ai/tools/ide/worker/ideTabWorkerEntry.ts';

// info 内置 Rust 原生包来源（rust 构建已发布到 vendor，作为 staging 替换输入）
const vendorNative = path.join(appRoot, 'build', 'ide', 'vendor', '@yuna-platform', 'ide-natives');

// info 捆绑 Bun（binaryResolver 同款平台目录命名：win32-x64 / darwin-arm64 ...）
const bunExe = path.join(
  appRoot,
  'resources',
  'binaries',
  `${process.platform}-${process.arch}`,
  process.platform === 'win32' ? 'bun.exe' : 'bun',
);

// info 原生包改为内置 Rust addon：staging 安装后移除 npm natives，改用 vendor 内置包 + 兼容别名
// info vendor 由 rust 构建发布到 build/ide/vendor，本脚本仅负责拷入 staging 与生成别名

/** 执行 bun install（初次安装与依赖清单变更共用） */
function runBunInstall() {
  const installResult = spawnSync(bunExe, ['install', '--ignore-scripts'], {
    cwd: staging,
    stdio: 'inherit',
  });
  if (installResult.status !== 0) {
    console.error('[bundle-ide-tool] bun install 失败');
    process.exit(1);
  }
}

/** 握手自检超时（毫秒） */
// info 握手超时放宽到 120s：并行打包期间 Vite 占满 CPU，bun 冷启动解析 34MB+ 产物可能超 30s；
// info 真实故障（worker 提前退出/报错帧）走 finalize 即时收口，不受超时放宽影响
const HANDSHAKE_TIMEOUT_MS = 120_000;

// info fail-loud：捆绑 Bun 缺失时直接终止并给出修复指引
if (!existsSync(bunExe)) {
  console.error(`[bundle-ide-tool] 捆绑 Bun 缺失: ${bunExe}`);
  console.error('[bundle-ide-tool] 请先执行 pnpm run download:binaries 安装二进制依赖');
  process.exit(1);
}

// info 1. staging 清理与源码重拷贝（保留 node_modules / bun.lock / package.json）
rmSync(path.join(staging, 'worker'), { recursive: true, force: true });
rmSync(path.join(staging, 'src'), { recursive: true, force: true });
rmSync(path.join(staging, 'protocol.ts'), { force: true });
rmSync(path.join(staging, 'clientTypes.ts'), { force: true });
rmSync(path.join(staging, 'computerActionPolicy.ts'), { force: true });
rmSync(path.join(staging, 'capabilityToolCatalog.ts'), { force: true });
rmSync(path.join(staging, 'lspSettingsRuntime.ts'), { force: true });
rmSync(path.join(staging, 'dist'), { recursive: true, force: true });
// info 源码按原始目录镜像，保留 worker 到 aiRuntime 的相对路径（扁平拷贝会导致模块解析失败）
cpSync(sourceAiDir, stagingAiDir, {
  recursive: true,
  filter: (source) => !source.includes(`${path.sep}__tests__`),
});
// info worker 共享安全契约位于 aiRuntime/securityCore，仅含纯环境/路径工具，需要一并镜像
cpSync(
  path.join(appRoot, 'src', 'main', 'utils', 'aiRuntime', 'securityCore'),
  path.join(staging, 'src', 'main', 'utils', 'aiRuntime', 'securityCore'),
  {
    recursive: true,
    filter: (source) => !source.includes(`${path.sep}__tests__`),
  },
);cpSync(sourceRelayV2Dir, stagingRelayV2Dir, {
  recursive: true,
  filter: (source) => !source.includes(`${path.sep}__tests__`),
});
console.log('[bundle-ide-tool] staging 源码镜像已同步');

// info 2. package.json 引擎版本与唯一版本来源对齐（缺失时生成；已存在但版本漂移时重写，防 staging 锁死旧版本）
const stagingPackageJson = path.join(staging, 'package.json');
let engineVersion;
try {
  engineVersion = resolveEngineVersion(appRoot);
} catch (error) {
  console.error(`[bundle-ide-tool] ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
let packageJsonChanged = false;
if (!existsSync(stagingPackageJson)) {
  writeFileSync(
    stagingPackageJson,
    `${JSON.stringify(
      {
        name: 'ide-tool-worker-staging',
        private: true,
        type: 'module',
        dependencies: { '@oh-my-pi/pi-coding-agent': engineVersion },
      },
      null,
      2,
    )}\n`,
  );
  packageJsonChanged = true;
  console.log(`[bundle-ide-tool] package.json 已生成 (omp ${engineVersion})`);
} else {
  const currentManifest = JSON.parse(readFileSync(stagingPackageJson, 'utf-8'));
  if (currentManifest.dependencies?.['@oh-my-pi/pi-coding-agent'] !== engineVersion) {
    currentManifest.dependencies['@oh-my-pi/pi-coding-agent'] = engineVersion;
    writeFileSync(stagingPackageJson, `${JSON.stringify(currentManifest, null, 2)}\n`);
    packageJsonChanged = true;
    console.log(`[bundle-ide-tool] 引擎版本漂移，package.json 已对齐 ${engineVersion}`);
  }
}

// info 3. node_modules 缺失或依赖清单变更时 bun install 安装/更新依赖（install 才读 package.json）
if (!existsSync(path.join(staging, 'node_modules')) || packageJsonChanged) {
  runBunInstall();
}

// info 3.1 安装后用内置 Rust 原生包替换 npm natives：移除旧主包/平台 leaf，落盘内置包并生成兼容别名
if (!existsSync(vendorNative)) {
  console.error(`[bundle-ide-tool] 内置 Rust 原生包缺失: ${vendorNative}`);
  console.error('[bundle-ide-tool] 请先执行 rust 构建将 addon 发布到 build/ide/vendor');
  process.exit(1);
}
try {
  replaceWorkerNatives({ stagingDir: staging, vendorNativeDir: vendorNative });
  validateInternalNatives(staging);
} catch (error) {
  console.error(`[bundle-ide-tool] 内置原生包替换失败: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
console.log('[bundle-ide-tool] 内置原生包与兼容别名已写入 staging');

// info 4. bun build 打包 worker（Bun 专属 API 保留 target=bun；内置包与兼容别名全部外置；omp 自打包虚拟模块外置且仅 legacy pi 插件懒加载触发）
// info pi-coding-agent 含 text 资源导入（模板/tool-views 等），产物必然多文件，必须 --outdir 而非 --outfile
const externalArgs = resolveWorkerExternalArgs();
const buildResult = spawnSync(
  bunExe,
  [
    'build',
    '--target=bun',
    ...externalArgs,
    '--external=omp-legacy-pi-modules',
    path.join(staging, stagingWorkerEntry),
    // info 标签页 worker 独立入口：上游按 `./tab-worker-entry.ts` 约定拉起独立 worker，
    // info 打包产物需提供该路径（同名入口文件由本脚本生成，转发到本产物）
    path.join(staging, stagingTabWorkerEntry),
    '--outdir',
    distDir,
  ],
  { cwd: staging, stdio: 'inherit' },
);
if (buildResult.status !== 0) {
  console.error('[bundle-ide-tool] bun build 失败');
  process.exit(1);
}

// info 生成同名入口文件（上游 URL 约定）：转发到打包出的标签页 worker 入口产物
// info 文件名为 .ts：运行时（Bun）可直接加载 TS 入口，且与上游约定完全一致
const tabWorkerShim = path.join(distDir, 'tab-worker-entry.ts');
if (!existsSync(path.join(distDir, 'ideTabWorkerEntry.js'))) {
  console.error('[bundle-ide-tool] bun build 未产出 ideTabWorkerEntry.js');
  process.exit(1);
}
writeFileSync(
  tabWorkerShim,
  [
    '// info 标签页 worker 入口（上游按 ./tab-worker-entry.ts 约定拉起）',
    "import './ideTabWorkerEntry.js';",
    '',
  ].join('\n'),
  'utf-8',
);
console.log('[bundle-ide-tool] 标签页 worker 同名入口已生成');

// info 入口文件统一为 ide-tool-worker.js（workerPaths 约定名；资源文件按哈希名独立存在，重命名入口不影响引用）
const bunEntry = path.join(distDir, 'ideToolWorker.js');
const workerEntry = path.join(distDir, 'ide-tool-worker.js');
if (!existsSync(bunEntry)) {
  console.error('[bundle-ide-tool] bun build 未产出 ideToolWorker.js');
  process.exit(1);
}
rmSync(workerEntry, { force: true });
cpSync(bunEntry, workerEntry);
rmSync(bunEntry, { force: true });

// info 写入引擎版本清单：扩展安装/升级不启动 worker，主进程直接读取该文件
writeFileSync(
  path.join(distDir, 'engine-version.json'),
  `${JSON.stringify({ version: engineVersion }, null, 2)}\n`,
  'utf8',
);
console.log(`[bundle-ide-tool] 引擎版本清单已生成 (${engineVersion})`);

// info 5. 拷贝内置原生包到 vendor 目录（electron-builder extraResources 默认排除 node_modules 目录名，
// info 因此产物侧用 omp/vendor 承载、extraResources 以 to: omp/node_modules/ 映射；每次全量重拷杜绝残留）
// info 源取自 staging/node_modules（3.1 已把 vendor 输入落盘为副本），vendor 目录随后重建
rmSync(path.join(staging, 'vendor'), { recursive: true, force: true });
for (const packageDir of [
  path.join('@yuna-platform', 'ide-natives'),
  path.join('@oh-my-pi', 'pi-natives'),
]) {
  const source = path.join(staging, 'node_modules', packageDir);
  if (!existsSync(source)) {
    console.error(`[bundle-ide-tool] 原生包缺失: ${packageDir}（staging 替换产物异常）`);
    process.exit(1);
  }
  const target = path.join(staging, 'vendor', packageDir);
  mkdirSync(path.dirname(target), { recursive: true });
  cpSync(source, target, { recursive: true });
}
console.log('[bundle-ide-tool] 内置原生包已拷贝到 staging/vendor');

// info 5.1 自检解析准备：vendor 临时映射为 dist/node_modules（Bun 从 worker 同级 node_modules 解析 natives）
const distNodeModules = path.join(distDir, 'node_modules');
rmSync(distNodeModules, { recursive: true, force: true });
cpSync(path.join(staging, 'vendor'), distNodeModules, { recursive: true });

// info 6. 握手自检：spawn dist 产物，等 ready 帧后 ping，收 ok 即通过
/** 握手自检：以 dist 为 cwd 启动产物并完成 ready+ping 往返 */
function handshakeSelfCheck() {
  return new Promise((resolve, reject) => {
    const child = spawn(bunExe, ['--no-env-file', 'dist/ide-tool-worker.js'], {
      cwd: staging,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let buffered = '';
    let settled = false;

    /** 收口（防重复 resolve/reject） */
    const finalize = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      child.kill();
      if (error) reject(new Error(`[bundle-ide-tool] 握手自检失败: ${error}`));
      else resolve(value);
    };

    const timer = setTimeout(
      () => finalize(`超时（${HANDSHAKE_TIMEOUT_MS}ms 内未完成 ready+ping 往返）`),
      HANDSHAKE_TIMEOUT_MS,
    );

    child.stdout.on('data', (chunk) => {
      buffered += chunk.toString('utf-8');
      let newlineIndex = buffered.indexOf('\n');
      while (newlineIndex !== -1 && !settled) {
        const line = buffered.slice(0, newlineIndex).trim();
        buffered = buffered.slice(newlineIndex + 1);
        newlineIndex = buffered.indexOf('\n');
        if (line === '') continue;
        let frame;
        try {
          frame = JSON.parse(line);
        } catch {
          continue;
        }
        if (frame.type === 'ready') {
          console.log(
            `[bundle-ide-tool] worker ready (omp ${frame.ideToolVersion}, tools: ${frame.tools.join(',')})`,
          );
          child.stdin.write(`${JSON.stringify({ op: 'ping', id: 1 })}\n`);
        } else if (frame.type === 'ok' && frame.id === 1) {
          finalize(null, true);
        } else if (frame.type === 'error') {
          finalize(`worker 报错: ${frame.code} ${frame.message}`);
        }
      }
    });

    child.stderr.on('data', (chunk) => {
      process.stderr.write(`[bundle-ide-tool][worker-stderr] ${chunk}`);
    });
    child.on('exit', (code) => {
      finalize(`worker 提前退出 (exit ${code})`);
    });
  });
}

await handshakeSelfCheck();
// info 6.1 兼容别名加载自检：确认别名指向内置包、关键导出可用且版本与内置包一致
const internalManifest = JSON.parse(
  readFileSync(path.join(staging, 'node_modules', '@yuna-platform', 'ide-natives', 'package.json'), 'utf8'),
);
const aliasManifest = JSON.parse(
  readFileSync(path.join(staging, 'node_modules', '@oh-my-pi', 'pi-natives', 'package.json'), 'utf8'),
);
if (internalManifest.version !== aliasManifest.version) {
  console.error(
    `[bundle-ide-tool] 兼容别名版本不一致: alias=${aliasManifest.version} internal=${internalManifest.version}`,
  );
  process.exit(1);
}
const expectedVersion = JSON.stringify(internalManifest.version);
const nativeProbe = spawnSync(
  bunExe,
  [
    '-e',
    [
      "import('@oh-my-pi/pi-natives').then((m)=>{",
      "for (const name of ['countTokens','diffLines','vcsGitDiscover']) {",
      "if (typeof m[name] !== 'function') { console.error('missing ' + name); process.exit(1); }",
      '}',
      `const version = typeof m.__yunaNativesBuildVersion === 'function' ? m.__yunaNativesBuildVersion() : null;`,
      `if (version !== ${expectedVersion}) { console.error('version mismatch ' + version); process.exit(1); }`,
      "}).catch((error)=>{ console.error(error); process.exit(1); });",
    ].join(''),
  ],
  { cwd: staging, stdio: 'inherit' },
);
if (nativeProbe.status !== 0) {
  console.error('[bundle-ide-tool] worker 兼容别名加载失败');
  process.exit(1);
}
console.log('[bundle-ide-tool] 兼容别名加载自检通过（导出 + 版本一致）');
// info 自检后清理临时解析目录，保持 dist 纯净（产物映射由 extraResources vendor → omp/node_modules 完成）
rmSync(distNodeModules, { recursive: true, force: true });
// info 同步生成 Yuna Browser Relay 扩展资源（随安装包分发，安装时由主进程写入 userData）
const relayGen = spawnSync(process.execPath, [path.join(appRoot, 'scripts', 'generate-browser-relay-extension.mjs')], {
  stdio: 'inherit',
});
if (relayGen.status !== 0) {
  console.error('[bundle-ide-tool] Browser Relay 扩展资源生成失败');
  process.exit(1);
}
console.log('[bundle-ide-tool] 握手自检通过');
console.log(`[bundle-ide-tool] 完成: ${path.join(distDir, 'ide-tool-worker.js')}`);
