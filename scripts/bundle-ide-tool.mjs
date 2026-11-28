// info IDE 工具 worker 打包脚本：staging(build/ide) → bun add 依赖 → bun build --target=bun → natives 拷贝 → 握手自检
// info 产物 build/ide/dist/ide-tool-worker.js + dist/node_modules/{pi-natives,pi-natives-win32-x64}
// info electron-builder 经 package.json extraResources 将 dist/ 拷入安装目录 omp/
// info 用法：node scripts/bundle-ide-tool.mjs

import { spawn, spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NATIVE_PLATFORMS, formatMatrixReport, validateNativesMatrix } from './natives-matrix.mjs';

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
const ideToolPocPackageJson = path.join(appRoot, 'build', 'ide-tool-poc', 'package.json');

// info 捆绑 Bun（binaryResolver 同款平台目录命名：win32-x64 / darwin-arm64 ...）
const bunExe = path.join(
  appRoot,
  'resources',
  'binaries',
  `${process.platform}-${process.arch}`,
  process.platform === 'win32' ? 'bun.exe' : 'bun',
);

// info 需随产物分发的外置 natives：主包 + 按当前平台动态探测的 pi-natives-* 子包（跨平台打包不硬编码）
// info pi-natives optionalDependencies 声明 linux/darwin/win32 × x64/arm64 六个平台包，bun install 只装当前平台

// info win32-arm64 平台子包在引擎目标版本缺失时的暂用版本；其余平台必须与 JS 主包同版本
const NATIVES_ARM64_FALLBACK_VERSION = '19.2.0';

/** 探测 staging 实际安装的 natives 包名（主包 + 按当前平台动态探测的 pi-natives-* 子包；跨平台打包不硬编码） */
function listNativePackages() {
  const scopeDir = path.join(staging, 'node_modules', '@oh-my-pi');
  if (!existsSync(scopeDir)) return [];
  return readdirSync(scopeDir)
    .filter((name) => name === 'pi-natives' || name.startsWith('pi-natives-'))
    .sort();
}

/** 执行 bun install（初次安装与残缺修复共用） */
function runBunInstall() {
  const installResult = spawnSync(bunExe, ['install'], {
    cwd: staging,
    stdio: 'inherit',
  });
  if (installResult.status !== 0) {
    console.error('[bundle-ide-tool] bun install 失败');
    process.exit(1);
  }
}

/** win32-arm64 缺失目标版本时，显式安装暂用版本并返回是否成功 */
function installArm64NativesFallback() {
  if (process.platform !== 'win32' || process.arch !== 'arm64') return false;
  console.warn(
    `[bundle-ide-tool] 引擎目标版本缺少 pi-natives-win32-arm64，暂用 ${NATIVES_ARM64_FALLBACK_VERSION}`,
  );
  const result = spawnSync(
    bunExe,
    ['add', `@oh-my-pi/pi-natives-win32-arm64@${NATIVES_ARM64_FALLBACK_VERSION}`],
    { cwd: staging, stdio: 'inherit' },
  );
  return result.status === 0;
}

/** 探测 natives 包名（平台子包缺失时视为残缺安装，自动 bun install 修复一次，仍缺失则 fail-loud） */
function detectNativePackages() {
  // info 残缺 node_modules（安装中断/手工清理）会缺平台子包，先补装再复查
  let packages = listNativePackages();
  if (!packages.some((name) => name.startsWith('pi-natives-'))) {
    console.log('[bundle-ide-tool] 未检测到 pi-natives 平台子包，执行 bun install 修复...');
    runBunInstall();
    packages = listNativePackages();
  }
  // info win32-arm64 平台上游缺目标版本：按暂用版本补装一次，仍缺失则 fail-loud
  if (!packages.some((name) => name.startsWith('pi-natives-')) && installArm64NativesFallback()) {
    packages = listNativePackages();
  }
  if (!packages.some((name) => name.startsWith('pi-natives-'))) {
    console.error(
      `[bundle-ide-tool] 未找到 pi-natives 平台子包（当前平台 ${process.platform}-${process.arch}），natives 安装异常`,
    );
    process.exit(1);
  }
  return packages;
}

/** 探测结果（build 与 vendor 拷贝共用；调用时机在 node_modules 就绪之后） */
let detectedNativePackages = null;
/** 取探测结果（缓存一次） */
function getNativePackages() {
  if (!detectedNativePackages) detectedNativePackages = detectNativePackages();
  return detectedNativePackages;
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

// info 2. package.json 引擎版本与 poc 清单对齐（缺失时生成；已存在但版本漂移时重写，防 staging 锁死旧版本）
const stagingPackageJson = path.join(staging, 'package.json');
const pocManifest = JSON.parse(readFileSync(ideToolPocPackageJson, 'utf-8'));
const engineVersion = pocManifest.dependencies?.['@oh-my-pi/pi-coding-agent'];
if (!engineVersion) {
  console.error('[bundle-ide-tool] 无法从 ide-tool-poc 解析 引擎版本，请先执行 build/ide-tool-poc 的安装');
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

// info 4. bun build 打包 worker（Bun 专属 API 保留 target=bun；natives 全部外置；omp 自打包虚拟模块外置且仅 legacy pi 插件懒加载触发）
// info pi-coding-agent 含 text 资源导入（模板/tool-views 等），产物必然多文件，必须 --outdir 而非 --outfile
const externalArgs = getNativePackages().flatMap((packageName) => ['--external', `@oh-my-pi/${packageName}`]);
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

// info 5. 拷贝 natives 到 vendor 目录（electron-builder extraResources 默认排除 node_modules 目录名，
// info 因此产物侧用 omp/vendor 承载、extraResources 以 to: omp/node_modules/ 映射；每次全量重拷杜绝残留）
rmSync(path.join(staging, 'vendor'), { recursive: true, force: true });
for (const packageName of getNativePackages()) {
  const source = path.join(staging, 'node_modules', '@oh-my-pi', packageName);
  if (!existsSync(source)) {
    console.error(`[bundle-ide-tool] natives 包缺失: ${packageName}（bun install 产物异常）`);
    process.exit(1);
  }
  const target = path.join(staging, 'vendor', '@oh-my-pi', packageName);
  mkdirSync(path.dirname(target), { recursive: true });
  cpSync(source, target, { recursive: true });
}
console.log('[bundle-ide-tool] natives 已拷贝到 staging/vendor');

// info 5.1 自检解析准备：vendor 临时映射为 dist/node_modules（Bun 从 worker 同级 node_modules 解析 natives）
const distNodeModules = path.join(distDir, 'node_modules');
rmSync(distNodeModules, { recursive: true, force: true });
cpSync(path.join(staging, 'vendor'), distNodeModules, { recursive: true });

// info 5.2 平台原生包矩阵校验：校验主包/平台 leaf 版本一致（arm64 缺失目标版本时允许显式回退并告警）
const matrixPlatform = `${process.platform}-${process.arch}`;
if (NATIVE_PLATFORMS.includes(matrixPlatform)) {
  const matrixReport = validateNativesMatrix({ root: distNodeModules, platforms: [matrixPlatform] });
  if (!matrixReport.ok) {
    console.error('[bundle-ide-tool] 平台原生包矩阵校验失败');
    console.error(formatMatrixReport(matrixReport));
    process.exit(1);
  }
  for (const warning of matrixReport.warnings) {
    console.warn(`[bundle-ide-tool] 原生包矩阵告警: ${warning}`);
  }
  console.log(`[bundle-ide-tool] 原生包矩阵校验通过 (${matrixPlatform})`);
} else {
  console.warn(`[bundle-ide-tool] 当前平台 ${matrixPlatform} 不在原生包矩阵内，跳过矩阵校验`);
}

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
