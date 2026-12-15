// CUA 共享纹理由原生插件构建脚本：编译 hop / ingress / frame-forwarding 三个 Node-API 插件。
// 产物输出到 resources/binaries/<platform>-<arch>/，并附构建记录 JSON 供运行时校验。
// Windows 使用 MSVC（vcvarsall.bat 定位），macOS 使用 clang++ 与 ad-hoc codesign。
// 用法：node scripts/build-cua-native.mjs [--arch x64|arm64]
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// 脚本目录与仓库根
const scriptDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(scriptDir, '..');
// 共享纹理原生源码根
const sharedTextureRoot = resolve(repoRoot, 'native', 'shared-texture');
// 帧转发接收器原生源码根
const frameForwardingRoot = resolve(repoRoot, 'native', 'frame-forwarding');

// 命令行架构参数
const archIndex = process.argv.indexOf('--arch');
const requestedArch = archIndex < 0 ? process.arch : process.argv[archIndex + 1];
// 仅支持 Windows/macOS 且架构为 arm64/x64
if ((requestedArch !== 'arm64' && requestedArch !== 'x64') || (process.platform !== 'darwin' && process.platform !== 'win32')) {
  throw new Error(`build-cua-native: 不支持的构建目标 ${process.platform}-${String(requestedArch)}`);
}
// 校验后的目标架构
const arch = requestedArch;
// 目标平台标签
const platform = `${process.platform}-${arch}`;
// 构建产物输出目录
const output = resolve(repoRoot, 'resources', 'binaries', platform);
mkdirSync(output, { recursive: true });

// MSVC 开发者环境输出标记
const ENVIRONMENT_MARKER = '--- cua native build environment ---';

// 解析 node-api-headers 包根目录
function resolveHeadersRoot() {
  const packageJson = createRequire(import.meta.url).resolve('node-api-headers/package.json');
  return dirname(packageJson);
}

// 解析 vcvarsall 目标参数（同架构直接使用，否则取 host_target 组合）
function vcvarsallTarget(host, targetArch) {
  return host === targetArch ? targetArch : `${host}_${targetArch}`;
}

// 解析 vcvarsall 打印的环境变量段
function parseDeveloperEnvironment(text) {
  const lines = text.split(/\r?\n/u);
  const marker = lines.findIndex((line) => line.trim() === ENVIRONMENT_MARKER);
  if (marker < 0) {
    throw new Error('build-cua-native: vcvarsall.bat 未输出开发者环境');
  }
  const environment = {};
  for (const line of lines.slice(marker + 1)) {
    const separator = line.indexOf('=', 1);
    if (separator > 0) {
      environment[line.slice(0, separator)] = line.slice(separator + 1);
    }
  }
  return environment;
}

// 取得指定架构的原生构建环境
function nativeBuildEnvironment(targetArch) {
  const headers = resolveHeadersRoot();
  const base = process.env;
  if (process.platform !== 'win32' || base.VSCMD_ARG_TGT_ARCH === targetArch) {
    return { ...base, DSH_NODE_API_HEADERS: headers };
  }
  const component = targetArch === 'arm64'
    ? 'Microsoft.VisualStudio.Component.VC.Tools.ARM64'
    : 'Microsoft.VisualStudio.Component.VC.Tools.x86.x64';
  const programFilesX86Entry = Object.entries(base).find(([name]) => name.toLowerCase() === 'programfiles(x86)');
  const programFilesX86 = programFilesX86Entry?.[1];
  const vswhere = programFilesX86 === undefined
    ? undefined
    : join(programFilesX86, 'Microsoft Visual Studio', 'Installer', 'vswhere.exe');
  if (vswhere === undefined || !existsSync(vswhere)) {
    throw new Error(`build-cua-native: 找不到 vswhere.exe（需要 Visual Studio C++ 构建工具 ${component}）`);
  }
  const located = spawnSync(vswhere, ['-latest', '-products', '*', '-requires', component, '-property', 'installationPath'], {
    encoding: 'utf8',
    env: base,
    windowsHide: true,
  });
  const installation = located.status === 0 ? located.stdout.trim() : '';
  if (installation === '') {
    throw new Error(`build-cua-native: 缺少 Visual Studio C++ 构建工具（${component}）`);
  }
  const vcvarsall = join(installation, 'VC', 'Auxiliary', 'Build', 'vcvarsall.bat');
  const target = vcvarsallTarget(process.arch, targetArch);
  // 选择已安装的最新 MSVC 工具集（旧版 STL 缺少部分符号）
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
    throw new Error(`build-cua-native: vcvarsall.bat ${target} 失败（${String(result.status)}）：${result.stdout}`);
  }
  return { ...parseDeveloperEnvironment(result.stdout), DSH_NODE_API_HEADERS: headers };
}

// 原生构建环境（含 node-api-headers 根路径）
const environment = nativeBuildEnvironment(arch);
// node-api-headers 根目录
const headers = environment.DSH_NODE_API_HEADERS ?? '';
if (headers === '') {
  throw new Error('build-cua-native: DSH_NODE_API_HEADERS 未设置');
}

// 定位 Node-API 头文件 include 目录
const candidates = [
  environment.DSH_NODE_INCLUDE,
  join(headers, 'include'),
  resolve(dirname(process.execPath), '..', 'include', 'node'),
].filter((candidate) => candidate !== undefined);
// 实际命中的头文件目录
const include = candidates.find((candidate) => existsSync(join(candidate, 'node_api.h')));
if (include === undefined) {
  throw new Error(`build-cua-native: 找不到 node_api.h（已查找 ${candidates.join(', ')}）`);
}

// 同步执行外部命令，非零退出即抛错
function run(command, args, cwd = sharedTextureRoot) {
  const result = spawnSync(command, args, { cwd, stdio: 'inherit', env: environment });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(`build-cua-native: ${command} 失败（${String(result.status)}）`);
  }
}

// 编译单个插件并写出构建记录
function buildAddon(name, moduleName, sourceRoot, sources, libraries, record = {}, windowsCompilerFlags = []) {
  // 插件产物路径
  const addon = resolve(output, `${name}.node`);
  rmSync(resolve(output, `${name}.json`), { force: true });
  // 预处理器宏
  const defines = ['NAPI_VERSION=8', `NODE_GYP_MODULE_NAME=${moduleName}`];
  if (process.platform === 'win32') {
    // 临时目录承载对象文件、导入库与 node.lib
    const scratch = mkdtempSync(join(tmpdir(), `yuna-${name}-`));
    try {
      // Node-API 导入库
      const library = join(scratch, 'node.lib');
      run('lib.exe', [
        '/nologo',
        `/def:${join(headers, 'def', 'node_api.def')}`,
        '/name:node.exe',
        `/machine:${arch}`,
        `/out:${library}`,
      ]);
      run('cl.exe', [
        '/nologo',
        '/LD',
        '/O2',
        '/EHsc',
        '/MD',
        '/std:c++17',
        '/W4',
        ...windowsCompilerFlags,
        `/I${include}`,
        ...defines.map((define) => `/D${define}`),
        `/Fo${scratch}\\`,
        ...sources,
        'win-delay-load.cc',
        '/link',
        '/DELAYLOAD:node.exe',
        'delayimp.lib',
        library,
        ...libraries.win32,
        `/IMPLIB:${join(scratch, `${name}.lib`)}`,
        `/OUT:${addon}`,
      ], sourceRoot);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  } else {
    run('clang++', [
      '-arch', arch === 'x64' ? 'x86_64' : 'arm64',
      '-mmacosx-version-min=11.0',
      '-std=c++17',
      '-O2',
      '-fPIC',
      '-Wall',
      '-Wextra',
      `-I${include}`,
      ...defines.map((define) => `-D${define}`),
      '-shared',
      '-undefined',
      'dynamic_lookup',
      `-Wl,-install_name,@rpath/${name}.node`,
      ...sources,
      '-framework', 'IOSurface',
      '-framework', 'CoreFoundation',
      ...libraries.darwin,
      '-o', addon,
    ], sourceRoot);
    run('codesign', ['--force', '--sign', '-', addon], sourceRoot);
  }
  writeFileSync(resolve(output, `${name}.json`), `${JSON.stringify({
    platform,
    ...record,
    sha256: createHash('sha256').update(readFileSync(addon)).digest('hex'),
  }, null, 2)}\n`);
  console.log(`build-cua-native: 已构建 ${addon}`);
}

// 构建宿主侧 hop 插件
buildAddon('shared-texture-hop', 'dsh_shared_texture_hop', sharedTextureRoot, ['hop.cc', `hop-${process.platform}.cc`], { darwin: [], win32: [] });
// 构建主进程侧 ingress 插件
buildAddon(
  'shared-texture-ingress',
  'dsh_shared_texture_ingress',
  sharedTextureRoot,
  ['ingress.cc', `ingress-${process.platform}.cc`],
  { darwin: ['-lbsm'], win32: ['bcrypt.lib', 'dxgi.lib'] },
);

// 读取帧转发协议头以取得协议版本
const transportHeader = readFileSync(join(frameForwardingRoot, 'transport.h'), 'utf8');
// 协议版本号
const protocolVersion = Number(/DSH_FRAME_FORWARDING_PROTOCOL_VERSION (\d+)/u.exec(transportHeader)?.[1]);
if (!Number.isInteger(protocolVersion)) {
  throw new Error('build-cua-native: transport.h 缺少帧转发协议版本');
}
// 构建帧转发接收器插件（源文件位于帧转发源码目录，构建记录声明协议版本与握手能力）
buildAddon(
  'frame-forwarding',
  'dsh_frame_forwarding',
  sharedTextureRoot,
  ['receiver.cc', 'transport.cc', 'desktop-bridge.cc'].map((file) => join(frameForwardingRoot, file)),
  { darwin: ['-lbsm'], win32: ['d3d11.lib', 'dxgi.lib', 'advapi32.lib', 'bcrypt.lib'] },
  { protocolVersion, capabilities: ['transferable-tx', 'producer-local-handles'] },
  ['/D_WIN32_WINNT=0x0602'],
);
// 拷贝帧转发原生许可文件
copyFileSync(join(frameForwardingRoot, 'LICENSE'), join(output, 'frame-forwarding.LICENSE'));
