// CUA 平台辅助原生程序构建脚本：构建 app-cast 捕获 helper、cua-animations 动画 helper，
// 以及 cua-windows / cua-macos 平台 provider helper。
// Windows 需要 MSVC 开发者环境（app-cast）、.NET SDK（animations 与 cua-windows）；
// macOS 使用 Xcode 命令行工具（swift/xcrun）与 node 伴随构建。
// 用法：node scripts/build-cua-helpers.mjs [--arch x64|arm64]
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import cuaNativeBuildPlan from './cua-native-build-plan.cjs';
import cuaAppCastBuildEnv from './cua-app-cast-build-env.cjs';

// 原生构建计划工具集
const {
  buildWindowsHelperManifest,
  classifyWindowsCsFile,
  collectFiles,
  collectMacSwiftFiles,
  collectWindowsCsFiles,
  computeMacBundleDigest,
  createMacNotarizationPlan,
  createWindowsSigntoolArgs,
  macFixtureCompileArgs,
  macFixtureCompilePlan,
  parseDeveloperIdIdentity,
  resolveMacNotarizationConfig,
  resolveMacSigningIdentity,
  resolveMacSignKeychain,
  resolveWindowsSigningConfig,
  sha256File,
  updateHelperRecordSha256,
} = cuaNativeBuildPlan;

// 仓库根目录
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
// 命令行架构参数
const archIndex = process.argv.indexOf('--arch');
const arch = archIndex < 0 ? process.arch : process.argv[archIndex + 1];
if (arch !== 'arm64' && arch !== 'x64') {
  throw new Error(`build-cua-helpers: 不支持的架构 ${String(arch)}`);
}
if (process.platform !== 'win32' && process.platform !== 'darwin') {
  console.log('build-cua-helpers: 非 Windows/macOS 平台，跳过');
  process.exit(0);
}

// Windows helper 签名配置（未配置时告警并保持 unsigned）
const windowsSigning = process.platform === 'win32'
  ? resolveWindowsSigningConfig(process.env)
  : undefined;
if (windowsSigning !== undefined && !windowsSigning.configured) {
  console.log(`build-cua-helpers: 警告 ${windowsSigning.warning}`);
}

// 开发者环境输出标记
const ENVIRONMENT_MARKER = '--- cua helper build environment ---';

// 取得含 MSVC 工具链的开发者环境
function windowsDeveloperEnvironment() {
  const base = process.env;
  if (base.VSCMD_ARG_TGT_ARCH === arch) {
    return base;
  }
  const component = arch === 'arm64'
    ? 'Microsoft.VisualStudio.Component.VC.Tools.ARM64'
    : 'Microsoft.VisualStudio.Component.VC.Tools.x86.x64';
  const programFilesX86Entry = Object.entries(base).find(([name]) => name.toLowerCase() === 'programfiles(x86)');
  const vswhere = programFilesX86Entry === undefined
    ? undefined
    : join(programFilesX86Entry[1], 'Microsoft Visual Studio', 'Installer', 'vswhere.exe');
  if (vswhere === undefined || !existsSync(vswhere)) {
    throw new Error('build-cua-helpers: 找不到 vswhere.exe');
  }
  const located = spawnSync(vswhere, ['-latest', '-products', '*', '-requires', component, '-property', 'installationPath'], {
    encoding: 'utf8',
    env: base,
    windowsHide: true,
  });
  const installation = located.status === 0 ? located.stdout.trim() : '';
  if (installation === '') {
    throw new Error(`build-cua-helpers: 缺少 Visual Studio C++ 构建工具（${component}）`);
  }
  const vcvarsall = join(installation, 'VC', 'Auxiliary', 'Build', 'vcvarsall.bat');
  const target = process.arch === arch ? arch : `${process.arch}_${arch}`;
  // 选择已安装的最新 MSVC 工具集（旧版 STL 可能缺少预编译 SDK 依赖的导出符号）
  const toolsRoot = join(installation, 'VC', 'Tools', 'MSVC');
  const toolsVersion = readdirSync(toolsRoot)
    .filter((name) => /^\d+\.\d+\.\d+/u.test(name))
    .sort((a, b) => {
      const left = a.split('.').map(Number);
      const right = b.split('.').map(Number);
      for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
        const diff = (left[index] ?? 0) - (right[index] ?? 0);
        if (diff !== 0) {
          return diff;
        }
      }
      return 0;
    })
    .at(-1);
  const versionArg = toolsVersion === undefined ? '' : ` -vcvars_ver=${toolsVersion}`;
  const result = spawnSync(
    'cmd.exe',
    ['/d', '/s', '/c', `"call "${vcvarsall}" ${target}${versionArg} && echo ${ENVIRONMENT_MARKER} && set"`],
    {
      encoding: 'utf8',
      env: base,
      windowsHide: true,
      windowsVerbatimArguments: true,
      maxBuffer: 16 * 1024 * 1024,
    },
  );
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(`build-cua-helpers: vcvarsall.bat ${target} 失败（${String(result.status)}）`);
  }
  const lines = result.stdout.split(/\r?\n/u);
  const marker = lines.findIndex((line) => line.trim() === ENVIRONMENT_MARKER);
  if (marker < 0) {
    throw new Error('build-cua-helpers: vcvarsall.bat 未输出开发者环境');
  }
  const environment = { ...base };
  for (const line of lines.slice(marker + 1)) {
    const separator = line.indexOf('=', 1);
    if (separator > 0) {
      environment[line.slice(0, separator)] = line.slice(separator + 1);
    }
  }
  return environment;
}

// 解析已安装依赖包目录
function packageDir(specifier) {
  return dirname(createRequire(import.meta.url).resolve(`${specifier}/package.json`));
}

// 执行指定包的原生构建脚本
function buildHelper(specifier, env) {
  const root = packageDir(specifier);
  const script = join(root, 'native', 'build.mjs');
  console.log(`build-cua-helpers: 构建 ${specifier} (${process.platform}-${arch})`);
  const result = spawnSync(process.execPath, [script, '--arch', arch], {
    cwd: repoRoot,
    env,
    stdio: 'inherit',
  });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(`build-cua-helpers: ${specifier} 构建失败（${String(result.status)}）`);
  }
}

// 串行执行构建命令（失败立即中断）
function runCommand(label, command, args, options = {}) {
  console.log(`build-cua-helpers: ${label}`);
  const result = spawnSync(command, args, {
    cwd: options.cwd ?? repoRoot,
    env: options.env ?? process.env,
    encoding: options.capture ? 'utf8' : undefined,
    stdio: options.capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    windowsHide: true,
    maxBuffer: 32 * 1024 * 1024,
  });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    const detail = options.capture ? `\n${result.stdout ?? ''}\n${result.stderr ?? ''}` : '';
    throw new Error(`build-cua-helpers: ${label} 失败（${String(result.status ?? result.signal)}）${detail}`);
  }
  return result;
}

// 读取仓库 package.json 版本
function readRepoVersion() {
  return JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8')).version;
}

// 读取当前 git 提交（无 git 时回退零哈希）
function readGitCommit() {
  const result = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: repoRoot, encoding: 'utf8' });
  const commit = result.status === 0 ? result.stdout.trim() : '';
  return /^[a-f0-9]{40}$/u.test(commit) ? commit : '0'.repeat(40);
}

// 计算 Windows 原生源码内容摘要（覆盖全部 C# 与工程文件）
function windowsSourceDigest() {
  const root = join(repoRoot, 'native', 'cua-windows');
  const files = new Set(['cua-windows.slnx', 'Directory.Build.props']);
  for (const extension of ['.cs', '.csproj', '.slnx', '.props', '.json', '.manifest']) {
    for (const file of collectFiles(root, extension)) {
      files.add(file);
    }
  }
  const hash = createHash('sha256');
  for (const file of [...files].sort()) {
    const fullPath = join(root, file);
    if (!existsSync(fullPath)) {
      continue;
    }
    hash.update(`${file}\0${sha256File(fullPath)}\0`);
  }
  return hash.digest('hex');
}

// 编译 capture-probe 独立 .NET Framework 探针（仅验证源码可编译）
function compileWindowsCaptureProbe() {
  const frameworkDir = join(process.env.WINDIR ?? 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319');
  const compiler = join(frameworkDir, 'csc.exe');
  if (!existsSync(compiler)) {
    throw new Error(`build-cua-helpers: 找不到 .NET Framework csc.exe（${compiler}）`);
  }
  const probeDir = join(repoRoot, 'native', 'cua-windows', 'capture-probe');
  const scratch = mkdtempSync(join(tmpdir(), 'cua-capture-probe-'));
  try {
    const executable = join(scratch, 'CaptureProbe.exe');
    runCommand('编译 capture-probe', compiler, [
      '/nologo',
      '/target:exe',
      '/platform:x64',
      `/out:${executable}`,
      `/win32manifest:${join(probeDir, 'app.manifest')}`,
      '/r:System.Drawing.dll',
      '/r:System.Windows.Forms.dll',
      '/r:System.Web.Extensions.dll',
      `/r:${join(frameworkDir, 'WPF', 'UIAutomationClient.dll')}`,
      `/r:${join(frameworkDir, 'WPF', 'UIAutomationTypes.dll')}`,
      `/r:${join(frameworkDir, 'WPF', 'WindowsBase.dll')}`,
      join(probeDir, 'CaptureProbe.cs'),
    ]);
    if (!existsSync(executable)) {
      throw new Error('build-cua-helpers: capture-probe 编译未产出可执行文件');
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

// 找出 Windows SDK 中的 signtool.exe
function resolveSigntoolExecutable(config) {
  if (typeof config.signtool === 'string' && config.signtool !== '') {
    if (!existsSync(config.signtool)) {
      throw new Error(`build-cua-helpers: 找不到 CUA_WIN_SIGNTOOL 指定的签名工具 ${config.signtool}`);
    }
    return config.signtool;
  }
  const programRoots = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles]
    .filter((value) => typeof value === 'string' && value !== '');
  for (const programRoot of programRoots) {
    const kitsRoot = join(programRoot, 'Windows Kits', '10', 'bin');
    if (!existsSync(kitsRoot)) {
      continue;
    }
    const versions = readdirSync(kitsRoot)
      .filter((name) => /^\d+\.\d+\.\d+\.\d+/u.test(name))
      .sort((left, right) => {
        const leftParts = left.split('.').map(Number);
        const rightParts = right.split('.').map(Number);
        for (let index = 0; index < Math.max(leftParts.length, rightParts.length); index += 1) {
          const diff = (rightParts[index] ?? 0) - (leftParts[index] ?? 0);
          if (diff !== 0) {
            return diff;
          }
        }
        return 0;
      });
    for (const version of versions) {
      const candidates = [...new Set(['x64', process.arch, 'x86'])];
      for (const candidateArch of candidates) {
        const candidate = join(kitsRoot, version, candidateArch, 'signtool.exe');
        if (existsSync(candidate)) {
          return candidate;
        }
      }
    }
  }
  throw new Error('build-cua-helpers: 找不到 signtool.exe，请安装 Windows SDK 或设置 CUA_WIN_SIGNTOOL');
}

// 对 Windows helper 可执行文件执行 Authenticode 签名
function signWindowsExecutable(filePath, config) {
  if (config === undefined || !config.configured) {
    return false;
  }
  if (!existsSync(filePath)) {
    throw new Error(`build-cua-helpers: 待签名文件不存在 ${filePath}`);
  }
  if (config.method === 'pfx' && !existsSync(config.certPath)) {
    throw new Error(`build-cua-helpers: 找不到 Windows 代码签名证书 ${config.certPath}`);
  }
  const signtool = resolveSigntoolExecutable(config);
  runCommand(`签名 ${filePath}`, signtool, createWindowsSigntoolArgs(config, filePath));
  console.log(`build-cua-helpers: 已签名 ${filePath}`);
  return true;
}

// 签名 helper 并刷新其构建记录中的可执行文件摘要
function signWindowsPackageHelper(executablePath, recordPath) {
  if (windowsSigning === undefined || !windowsSigning.configured) {
    return;
  }
  signWindowsExecutable(executablePath, windowsSigning);
  updateHelperRecordSha256(recordPath, executablePath);
  console.log(`build-cua-helpers: 已更新 helper 构建记录 ${recordPath}`);
}

// 构建 Windows 平台 provider helper 并写出打包元数据
function buildWindowsProvider() {
  const nativeRoot = join(repoRoot, 'native', 'cua-windows');
  // 静态校验全部 C# 文件归类，确保无源码缺口
  const csFiles = collectWindowsCsFiles(repoRoot);
  const uncovered = csFiles.filter((file) => classifyWindowsCsFile(file) === 'uncovered');
  if (uncovered.length > 0) {
    throw new Error(`build-cua-helpers: 存在未纳入编译的 C# 源文件: ${uncovered.join(', ')}`);
  }
  // 先生成协议约束再编译
  runCommand('生成 Windows 协议', process.execPath, [
    '--import', 'tsx', join(nativeRoot, 'generate-protocol.ts'),
  ]);
  // 编译整个解决方案
  runCommand('编译 cua-windows 解决方案', 'dotnet', [
    'build', join(nativeRoot, 'cua-windows.slnx'), '--configuration', 'Release',
  ]);
  // 运行协议测试
  runCommand('运行 Protocol.Tests', 'dotnet', [
    'run',
    '--project', join(nativeRoot, 'tests', 'Protocol.Tests.csproj'),
    '--configuration', 'Release',
    '--no-build',
  ]);
  // 独立编译 capture-probe 探针
  compileWindowsCaptureProbe();
  // 发布自包含 helper 产物
  const rid = arch === 'x64' ? 'win-x64' : 'win-arm64';
  const outputDir = join(nativeRoot, 'bin', `win-${arch}`);
  rmSync(outputDir, { recursive: true, force: true });
  mkdirSync(outputDir, { recursive: true });
  runCommand('发布 cua-windows helper', 'dotnet', [
    'publish', join(nativeRoot, 'entry', 'CuaWindows.csproj'),
    '--configuration', 'Release',
    '--runtime', rid,
    '--self-contained', 'true',
    '--output', outputDir,
  ]);
  // 读取 .NET SDK 版本进入构建键
  let dotnetVersion = 'unknown';
  try {
    dotnetVersion = runCommand('读取 dotnet 版本', 'dotnet', ['--version'], { capture: true }).stdout.trim();
  } catch {
    dotnetVersion = 'unknown';
  }
  // 生成 helper 元数据（包含全部文件摘要，签名后再计算以确保摘要一致）
  const executablePath = join(outputDir, 'dsh-cua-windows.exe');
  signWindowsExecutable(executablePath, windowsSigning);
  const buildKey = createHash('sha256')
    .update(`windows\0${rid}\0${dotnetVersion}\0${windowsSourceDigest()}`)
    .digest('hex');
  const manifest = buildWindowsHelperManifest({
    directory: outputDir,
    version: readRepoVersion(),
    commit: readGitCommit(),
    buildKey,
    architecture: arch,
    signing: windowsSigning !== undefined && windowsSigning.configured ? 'authenticode' : 'unsigned',
  });
  writeFileSync(join(outputDir, 'cua-helper.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`build-cua-helpers: Windows provider helper 已产出 ${outputDir}`);
}

// 编译 macOS 全部 Swift 测试 fixture（验证独立 fixture 可编译）
function compileMacFixtures(nativeRoot) {
  const scratch = mkdtempSync(join(tmpdir(), 'cua-mac-fixtures-'));
  try {
    for (const fixture of macFixtureCompilePlan()) {
      const output = join(scratch, fixture.name);
      const args = ['swiftc', ...macFixtureCompileArgs(fixture, nativeRoot, output)];
      runCommand(`编译 macOS fixture ${fixture.name}`, '/usr/bin/xcrun', args);
      if (!existsSync(output)) {
        throw new Error(`build-cua-helpers: macOS fixture ${fixture.name} 编译未产出可执行文件`);
      }
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

// 通过钥匙串发现可用的 Developer ID 签名身份
function discoverDeveloperIdIdentity() {
  const result = spawnSync('/usr/bin/security', ['find-identity', '-v', '-p', 'codesigning'], {
    encoding: 'utf8',
  });
  if (result.status !== 0) {
    return undefined;
  }
  return parseDeveloperIdIdentity(result.stdout);
}

// 构建 macOS 平台 provider helper（含按主应用身份签名或 ad-hoc 降级）
function buildMacProvider() {
  const nativeRoot = join(repoRoot, 'native', 'cua-macos', 'native');
  // 校验 Swift 文件清单与覆盖情况
  const swiftFiles = collectMacSwiftFiles(repoRoot);
  if (swiftFiles.length === 0) {
    throw new Error('build-cua-helpers: 未找到 macOS Swift 源码');
  }
  // 先生成协议约束
  runCommand('生成 macOS 协议', process.execPath, [
    '--import', 'tsx', join(nativeRoot, 'generate-protocol.ts'),
  ]);
  // 运行 Swift 测试
  runCommand('运行 macOS Swift 测试', '/usr/bin/xcrun', [
    'python3', join(nativeRoot, 'tests', 'test_swift.py'),
  ]);
  // 编译全部独立 fixture
  compileMacFixtures(nativeRoot);
  // 解析签名身份与钥匙串（未配置时降级 ad-hoc）
  const signing = resolveMacSigningIdentity({ env: process.env, discoverIdentity: discoverDeveloperIdIdentity });
  const keychain = resolveMacSignKeychain(process.env);
  console.log(
    `build-cua-helpers: macOS 签名身份 ${signing.identity}（来源 ${signing.source}${signing.degraded ? '，降级 ad-hoc' : ''}）`,
  );
  const outputDir = join(nativeRoot, 'bin', `darwin-${arch}`);
  rmSync(outputDir, { recursive: true, force: true });
  mkdirSync(outputDir, { recursive: true });
  const appArgs = [
    join(nativeRoot, 'build_app.py'),
    '--arch', arch === 'x64' ? 'x86_64' : 'arm64',
    '--output-directory', outputDir,
    '--identity', signing.identity,
  ];
  if (keychain !== undefined && signing.identity !== '-') {
    appArgs.push('--keychain', keychain);
  }
  runCommand('构建 macOS provider 应用包', '/usr/bin/xcrun', ['python3', ...appArgs]);
  if (!existsSync(join(outputDir, 'current.json'))) {
    throw new Error(`build-cua-helpers: macOS provider 产物缺少 current.json（${outputDir}）`);
  }
  // 按环境变量执行公证与票据装订；未配置凭据时显式告警
  const notarization = resolveMacNotarizationConfig(process.env);
  if (signing.degraded) {
    console.log('build-cua-helpers: 警告 macOS 当前为 ad-hoc 签名，无法提交 Apple 公证');
    if (!notarization.configured && notarization.warning !== undefined) {
      console.log(`build-cua-helpers: 警告 ${notarization.warning}`);
    }
  } else if (!notarization.configured) {
    console.log(`build-cua-helpers: 警告 ${notarization.warning}`);
  } else {
    const receiptPath = join(outputDir, 'current.json');
    const receipt = JSON.parse(readFileSync(receiptPath, 'utf8'));
    const oldBundle = receipt.bundle;
    if (typeof oldBundle !== 'string' || !/^[a-f0-9]{64}$/u.test(oldBundle)) {
      throw new Error(`build-cua-helpers: macOS current.json 回执无效（${receiptPath}）`);
    }
    const appPath = join(outputDir, oldBundle, 'DSH Computer Use.app');
    const scratch = mkdtempSync(join(tmpdir(), 'cua-macos-notarize-'));
    try {
      const zipPath = join(scratch, 'DSH Computer Use.zip');
      for (const step of createMacNotarizationPlan({
        appPath,
        zipPath,
        credentials: notarization,
      })) {
        runCommand(`macOS 公证：${step.label}`, step.command, step.args);
      }
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
    // 装订公证票据会改变应用包内容，按新内容摘要重新登记产物目录
    const newBundle = computeMacBundleDigest(appPath);
    if (newBundle !== oldBundle) {
      const nextDir = join(outputDir, newBundle);
      rmSync(nextDir, { recursive: true, force: true });
      renameSync(join(outputDir, oldBundle), nextDir);
      writeFileSync(receiptPath, `${JSON.stringify({ bundle: newBundle })}\n`);
      console.log(`build-cua-helpers: macOS provider 公证后重新登记产物 ${newBundle}`);
    }
  }
  console.log(`build-cua-helpers: macOS provider helper 已产出 ${outputDir}`);
}

// 平台构建环境
const environment = process.platform === 'win32' ? windowsDeveloperEnvironment() : process.env;
// 应用捕获 helper 所属包目录
const appCastRoot = packageDir('@deepseek-ai/dsh-app-cast');
// 操作动画 helper 所属包目录
const animationsRoot = packageDir('@deepseek-ai/dsh-cua-animations');
// 构建应用捕获 helper（Windows 下兼容新版 MSVC 的 C++/WinRT 头文件检查）
const appCastEnvironment = process.platform === 'win32'
  ? cuaAppCastBuildEnv.withWindowsCoroutineCompat(environment)
  : environment;
buildHelper('@deepseek-ai/dsh-app-cast', appCastEnvironment);
// 构建操作动画 helper
buildHelper('@deepseek-ai/dsh-cua-animations', environment);
if (process.platform === 'win32') {
  // 签名 Windows 平台 helper 并同步构建记录摘要
  const appCastBin = join(appCastRoot, 'native', 'bin', `win32-${arch}`);
  signWindowsPackageHelper(
    join(appCastBin, 'dsh-app-cast-helper.exe'),
    join(appCastBin, 'dsh-app-cast-helper.json'),
  );
  const animationsBin = join(animationsRoot, 'native', 'bin', `win32-${arch}`);
  signWindowsPackageHelper(
    join(animationsBin, 'dsh-cua-animator.exe'),
    join(animationsBin, 'dsh-cua-animator.json'),
  );
}
// 构建平台 provider helper
if (process.platform === 'win32') {
  buildWindowsProvider();
} else {
  buildMacProvider();
}
console.log('build-cua-helpers: 全部完成');
