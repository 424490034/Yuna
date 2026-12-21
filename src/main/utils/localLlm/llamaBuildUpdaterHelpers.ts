/**
 * llama.cpp 构建自动更新的纯辅助逻辑：发布选择、构建目录、CMake 参数继承与源码目录定位。
 */
import path from 'node:path';

// 预留一个新的构建目录（不递归创建，已存在则报错）
export async function reserveBuildFolder(
  parent: string,
  build: number,
  mkdir: (target: string) => Promise<void>,
): Promise<string> {
  const base = path.join(parent, `build-cuda-b${build}`);
  for (let i = 1; i <= 100; i += 1) {
    const dir = i === 1 ? base : `${base}-${i}`;
    try {
      await mkdir(dir);
      return dir;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
  }
  throw new Error(`无法在 ${parent} 中找到空闲的 build-cuda-b${build} 目录名。`);
}

// 从 GitHub 发布列表中选出编号最大的 b<N> 正式发布
export function pickNewestBuildRelease(
  list: unknown,
): { tag: string; build: number } | null {
  if (!Array.isArray(list)) return null;
  let best: { tag: string; build: number } | null = null;
  for (const r of list) {
    const rel = r as { tag_name?: unknown; draft?: unknown } | null;
    if (!rel || rel.draft === true || typeof rel.tag_name !== 'string') continue;
    const m = /^b(\d+)$/.exec(rel.tag_name);
    if (!m) continue;
    const build = Number(m[1]);
    if (Number.isSafeInteger(build) && (!best || build > best.build)) {
      best = { tag: rel.tag_name, build };
    }
  }
  return best;
}

// 从 llama-server 的版本文字中解析 build 号与 commit
export function parseBuild(
  version: string | undefined | null,
): { build: number | null; commit: string | null } {
  const v = version ?? '';
  const m =
    /\bbuild:?\s+(\d+)(?:,\s*commit\s+([0-9a-f]+))?/i.exec(v) ??
    /^\s*(\d+)\s*\(([0-9a-f]+)\)/i.exec(v);
  return { build: m ? Number(m[1]) : null, commit: m?.[2] ?? null };
}

// 新构建目录名：build-cuda-b<N>，重名时追加 -2、-3
export function nextBuildFolder(
  parent: string,
  build: number,
  exists: (target: string) => boolean,
): string {
  const base = path.join(parent, `build-cuda-b${build}`);
  if (!exists(base)) return base;
  for (let i = 2; ; i += 1) {
    const dir = `${base}-${i}`;
    if (!exists(dir)) return dir;
  }
}

// CMakeCache.txt 的一条记录
export interface CacheEntry {
  name: string;
  type: string;
  value: string;
}

// 解析 CMakeCache.txt 的全部条目
export function parseCMakeCache(text: string): CacheEntry[] {
  const out: CacheEntry[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line || line.startsWith('//') || line.startsWith('#')) continue;
    const m = /^([A-Za-z_][\w.+-]*):([A-Z_]+)=(.*)$/.exec(line);
    if (m) out.push({ name: m[1], type: m[2], value: m[3] });
  }
  return out;
}

// 可复制的条目类型
const COPIED_TYPES = new Set(['BOOL', 'STRING', 'UNINITIALIZED']);
// 无论类型都要复制的伴随选项
const COMPANIONS = new Set([
  'CMAKE_TOOLCHAIN_FILE',
  'CMAKE_PREFIX_PATH',
  'BUILD_SHARED_LIBS',
  'CMAKE_CUDA_COMPILER',
  'CUDAToolkit_ROOT',
  'OPENSSL_ROOT_DIR',
  'CURL_DIR',
]);
// 非 Visual Studio 生成器时才复制的构建类型与工具
const SINGLE_TOOL_COMPANIONS = new Set([
  'CMAKE_BUILD_TYPE',
  'CMAKE_MAKE_PROGRAM',
  'CMAKE_C_COMPILER',
  'CMAKE_CXX_COMPILER',
  'CMAKE_LINKER',
]);
// 需要仍存在的工具路径
const TOOL_PATHS = [
  'CMAKE_C_COMPILER',
  'CMAKE_CXX_COMPILER',
  'CMAKE_CUDA_COMPILER',
  'CMAKE_LINKER',
  'CMAKE_MAKE_PROGRAM',
];
// find_program/find_package 的结果
const FOUND = /_FOUND$/;
// 无需写类型名的条目类型
const UNTYPED = new Set(['UNINITIALIZED', 'INTERNAL', 'STATIC']);
// 会固定旧构建编号的条目
const VERSION_LIKE = /(^|_)(BUILD_NUMBER|BUILD_COMMIT|COMMIT|VERSION)(_|$)/;

// 生成器信息
export interface GeneratorInfo {
  name: string;
  visualStudio: boolean;
  multiConfig: boolean;
}

// 解析生成器类型
export function generatorInfo(name: string): GeneratorInfo | null {
  if (/^Visual Studio \d+/.test(name)) {
    return { name, visualStudio: true, multiConfig: true };
  }
  if (name === 'Ninja Multi-Config') {
    return { name, visualStudio: false, multiConfig: true };
  }
  if (
    /^(Ninja|NMake Makefiles|NMake Makefiles JOM|Unix Makefiles|MinGW Makefiles|MSYS Makefiles)$/.test(
      name,
    )
  ) {
    return { name, visualStudio: false, multiConfig: false };
  }
  return null;
}

// 从旧构建缓存推导出的 CMake 参数
export interface CMakeArgs {
  args: string[];
  cmake: string | null;
  generator: GeneratorInfo;
  buildType: string;
  compiler: string;
  needsMsvcEnv: boolean;
  toolPaths: { name: string; path: string }[];
}

// 从旧构建的 CMakeCache.txt 生成新构建的配置参数
export function cmakeArgsFromCache(
  text: string,
  sourceDir: string,
  buildDir: string,
): CMakeArgs | { error: string } {
  const entries = parseCMakeCache(text);
  const get = (name: string): string => entries.find((e) => e.name === name)?.value ?? '';
  const name = get('CMAKE_GENERATOR');
  if (!name) {
    return { error: '当前构建的 CMakeCache.txt 没有记录生成器，无法复制它的配置。' };
  }
  const generator = generatorInfo(name);
  if (!generator) {
    return {
      error: `当前构建使用生成器 "${name}"，更新器无法运行它；仅支持 Visual Studio、Ninja、NMake 与 Makefiles 生成器。`,
    };
  }
  const args = ['-S', sourceDir, '-B', buildDir, '-G', name];
  if (generator.visualStudio) {
    const platform = get('CMAKE_GENERATOR_PLATFORM');
    if (platform) args.push('-A', platform);
    const toolset = get('CMAKE_GENERATOR_TOOLSET');
    if (toolset) args.push('-T', toolset);
  }
  for (const e of entries) {
    if (e.value === '' || FOUND.test(e.name)) continue;
    const companion =
      COMPANIONS.has(e.name) ||
      (!generator.visualStudio && SINGLE_TOOL_COMPANIONS.has(e.name));
    const wanted =
      companion ||
      (((/^(GGML|LLAMA)_/.test(e.name) && !VERSION_LIKE.test(e.name)) ||
        e.name === 'CMAKE_CUDA_ARCHITECTURES') &&
        COPIED_TYPES.has(e.type));
    if (!wanted) continue;
    args.push(
      UNTYPED.has(e.type) ? `-D${e.name}=${e.value}` : `-D${e.name}:${e.type}=${e.value}`,
    );
  }
  const compiler = get('CMAKE_CXX_COMPILER') || get('CMAKE_C_COMPILER');
  const needsMsvcEnv =
    !generator.visualStudio &&
    (compiler
      ? /(^|[\\/])(clang-)?cl\.exe$/i.test(compiler)
      : /^(Ninja|NMake)/.test(name));
  const toolPaths = generator.visualStudio
    ? []
    : TOOL_PATHS.map((n) => ({ name: n, path: get(n) })).filter((t) => t.path !== '');
  return {
    args,
    cmake: get('CMAKE_COMMAND') || null,
    generator,
    buildType: get('CMAKE_BUILD_TYPE'),
    compiler,
    needsMsvcEnv,
    toolPaths,
  };
}

// 找到编译器所属 Visual Studio 的 vcvars64.bat
export function findVcvars(
  compiler: string,
  exists: (target: string) => boolean,
  realpath: (target: string) => string,
): { bat: string; version: string } | { error: string } {
  let long: string;
  try {
    long = realpath(compiler);
  } catch {
    return { error: `当前构建使用的编译器（${compiler}）已不再安装。` };
  }
  const m = /[\\/]MSVC[\\/](\d+\.\d+\.\d+)[\\/]/i.exec(long);
  if (!m) {
    return { error: `无法从 ${long} 读取当前构建所用编译器的 MSVC 版本。` };
  }
  let dir = path.dirname(long);
  for (let level = 0; level < 12; level += 1) {
    const bat = path.join(dir, 'VC', 'Auxiliary', 'Build', 'vcvars64.bat');
    if (exists(bat)) return { bat, version: m[1] };
    const up = path.dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return { error: `在编译器（${long}）上方没有找到 vcvars64.bat。` };
}

// 解析 cmd 的 set 输出
export function parseSetOutput(text: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const m = /^([^=\s][^=]*)=(.*)$/.exec(line);
    if (m) env[m[1]] = m[2];
  }
  return env;
}

// 把 extra 合并进 base（键名不区分大小写，与 Windows 一致）
export function mergeEnv(
  base: NodeJS.ProcessEnv,
  extra: Record<string, string>,
): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = { ...base };
  for (const [k, v] of Object.entries(extra)) {
    for (const key of Object.keys(out)) {
      if (key.toUpperCase() === k.toUpperCase()) delete out[key];
    }
    out[k] = v;
  }
  return out;
}

// 是否指向 llama.cpp 上游仓库（https / ssh 形式）
export function isUpstreamUrl(url: string): boolean {
  return /^(?:https?:\/\/(?:[^@/]+@)?github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)(?:ggml-org|ggerganov)\/llama\.cpp(?:\.git)?\/?$/i.test(
    url.trim(),
  );
}

// 解析 git remote -v 输出
export function parseRemotes(output: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const line of output.split(/\r?\n/)) {
    const m = /^([^\t]+)\t(.+?)\s+\(fetch\)\s*$/.exec(line);
    if (m) out.set(m[1].trim(), m[2].trim());
  }
  return out;
}

// 新构建的配置名与可执行文件相对路径
export function buildConfigOf(
  exeRel: string,
  multiConfig = true,
  buildType = '',
): { config: string; exeRel: string } {
  if (!multiConfig) return { config: buildType || 'Release', exeRel };
  const m = /^bin[\\/]([A-Za-z][\w]*)$/.exec(exeRel);
  const config = m ? m[1] : 'Release';
  return { config, exeRel: path.join('bin', config) };
}

// 从起始目录向上查找 CMakeCache.txt 所在构建目录
export function findBuildDir(
  startDir: string,
  exists: (target: string) => boolean,
): string | null {
  let dir = startDir;
  for (let level = 0; level < 10; level += 1) {
    if (exists(path.join(dir, 'CMakeCache.txt'))) return dir;
    const up = path.dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return null;
}

// 是否为 llama.cpp 源码树
export function isLlamaCheckout(
  dir: string,
  exists: (target: string) => boolean,
): boolean {
  return (
    exists(path.join(dir, '.git')) &&
    exists(path.join(dir, 'CMakeLists.txt')) &&
    exists(path.join(dir, 'include', 'llama.h')) &&
    exists(path.join(dir, 'ggml', 'CMakeLists.txt'))
  );
}

// 是否为本地盘符路径
export function isLocalDrivePath(p: string): boolean {
  return process.platform === 'win32'
    ? /^[A-Za-z]:[\\/]/.test(p)
    : p.startsWith('/') && !p.startsWith('//');
}

// 定位可执行文件所属构建目录与 llama.cpp 源码目录
export function locateCheckout(
  exePath: string,
  exists: (target: string) => boolean,
  cacheText = '',
): { checkout: string; buildDir: string } | { error: string } {
  const buildDir = findBuildDir(path.dirname(exePath), exists);
  if (!buildDir) {
    return { error: '当前 llama-server 没有构建目录（上方没有 CMakeCache.txt），无法在这里更新。' };
  }
  const home =
    parseCMakeCache(cacheText).find((e) => e.name === 'CMAKE_HOME_DIRECTORY')?.value ?? '';
  if (home) {
    if (!isLocalDrivePath(home)) {
      return { error: `当前构建来自 ${home}，它不是本地盘符上的目录，无法在这里更新。` };
    }
    const checkout = path.resolve(home);
    if (!isLlamaCheckout(checkout, exists)) {
      return {
        error: `当前构建来自 ${checkout}，它不是 llama.cpp 的 git 源码树（需要 .git、CMakeLists.txt、include/llama.h 与 ggml），无法在这里更新。`,
      };
    }
    return { checkout, buildDir };
  }
  let dir = path.dirname(buildDir);
  for (let level = 0; level < 10; level += 1) {
    if (isLlamaCheckout(dir, exists)) return { checkout: dir, buildDir };
    const up = path.dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return {
    error: '当前 llama-server 不是从 llama.cpp 源码树构建的（构建目录上方没有 .git 与 CMakeLists.txt），无法在这里更新。',
  };
}

// 两个路径是否指向同一位置（忽略大小写与斜杠）
export function samePath(a: string, b: string): boolean {
  const n = (p: string): string =>
    path.resolve(p).replace(/[\\/]+$/, '').toLowerCase();
  return n(a) === n(b);
}
