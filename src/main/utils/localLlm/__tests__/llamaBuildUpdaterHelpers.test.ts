/**
 * llama.cpp 构建更新纯辅助逻辑测试。
 */
import path from 'node:path';
import {
  buildConfigOf,
  cmakeArgsFromCache,
  findVcvars,
  isUpstreamUrl,
  locateCheckout,
  nextBuildFolder,
  parseBuild,
  parseCMakeCache,
  parseRemotes,
  pickNewestBuildRelease,
} from '../llamaBuildUpdaterHelpers';

// CMakeCache 测试数据
const CACHE = [
  '# This is the CMakeCache file.',
  '//Flag',
  'CMAKE_CUDA_ARCHITECTURES:UNINITIALIZED=89;120',
  'LLAMA_CURL:UNINITIALIZED=OFF',
  'GGML_CUDA:BOOL=ON',
  'GGML_CUDA_FA_ALL_QUANTS:BOOL=ON',
  'GGML_NATIVE:BOOL=ON',
  'GGML_CUDA_FA_QUANTS:STRING=q4_0-q4_0;q8_0-q8_0;f16-f16;bf16-bf16',
  'LLAMA_BUILD_SERVER:BOOL=ON',
  'LLAMA_BUILD_NUMBER:STRING=12681',
  'GGML_CCACHE_PROGRAM:FILEPATH=C:/ccache.exe',
  'GGML_SOME_DIR:PATH=C:/x',
  'GGML_STATIC_THING:STATIC=1',
  'GGML_INTERNAL_THING:INTERNAL=1',
  'CMAKE_BUILD_TYPE:STRING=Release',
  'CMAKE_COMMAND:INTERNAL=C:/Program Files/CMake/bin/cmake.exe',
  'CMAKE_GENERATOR:INTERNAL=Visual Studio 17 2022',
  'CMAKE_GENERATOR_PLATFORM:INTERNAL=x64',
  'CMAKE_GENERATOR_TOOLSET:INTERNAL=',
  '',
].join('\r\n');

// 项目根
const CO = 'C:\\ll';

describe('llamaBuildUpdaterHelpers', () => {
  it('选出编号最大的 b<N> 正式发布', () => {
    expect(
      pickNewestBuildRelease([
        { tag_name: 'v1.1.1' },
        { tag_name: 'b13171' },
        { tag_name: 'b13999', draft: true },
        { tag_name: 'b9999' },
        { tag_name: 'b13170x' },
        null,
      ]),
    ).toEqual({ tag: 'b13171', build: 13171 });
    expect(pickNewestBuildRelease([{ tag_name: 'v1.1.1' }])).toBeNull();
    expect(pickNewestBuildRelease({})).toBeNull();
  });

  it('从两种版本格式读取 build 号', () => {
    expect(parseBuild('1.0.0-dev (build 12681, commit d141011c2)')).toEqual({
      build: 12681,
      commit: 'd141011c2',
    });
    expect(parseBuild('12681 (d141011c2)')).toEqual({ build: 12681, commit: 'd141011c2' });
    expect(parseBuild(undefined)).toEqual({ build: null, commit: null });
  });

  it('新构建目录重名时追加序号', () => {
    const taken = new Set<string>();
    const exists = (p: string): boolean => taken.has(path.resolve(p).toLowerCase());
    expect(nextBuildFolder(CO, 13171, exists)).toBe(path.join(CO, 'build-cuda-b13171'));
    taken.add(path.resolve(path.join(CO, 'build-cuda-b13171')).toLowerCase());
    expect(nextBuildFolder(CO, 13171, exists)).toBe(path.join(CO, 'build-cuda-b13171-2'));
    taken.add(path.resolve(path.join(CO, 'build-cuda-b13171-2')).toLowerCase());
    expect(nextBuildFolder(CO, 13171, exists)).toBe(path.join(CO, 'build-cuda-b13171-3'));
  });

  it('复制 GGML/LLAMA 选项、保持分号值完整并映射生成器', () => {
    const r = cmakeArgsFromCache(CACHE, CO, 'C:\\ll\\build-cuda-b13171');
    if ('error' in r) throw new Error(r.error);
    expect(r.args.slice(0, 8)).toEqual([
      '-S',
      CO,
      '-B',
      'C:\\ll\\build-cuda-b13171',
      '-G',
      'Visual Studio 17 2022',
      '-A',
      'x64',
    ]);
    expect(r.args).not.toContain('-T');
    expect(r.args).toContain('-DCMAKE_CUDA_ARCHITECTURES=89;120');
    expect(r.args).toContain('-DLLAMA_CURL=OFF');
    expect(r.args).toContain('-DGGML_CUDA:BOOL=ON');
    expect(r.args).toContain('-DGGML_CUDA_FA_QUANTS:STRING=q4_0-q4_0;q8_0-q8_0;f16-f16;bf16-bf16');
    expect(r.args).toContain('-DLLAMA_BUILD_SERVER:BOOL=ON');
    const joined = r.args.join(' ');
    for (const skipped of [
      'GGML_CCACHE_PROGRAM',
      'GGML_SOME_DIR',
      'GGML_STATIC_THING',
      'GGML_INTERNAL_THING',
      'CMAKE_BUILD_TYPE',
      'LLAMA_BUILD_NUMBER',
      'CMAKE_COMMAND',
    ]) {
      expect(joined).not.toContain(skipped);
    }
    expect(r.cmake).toBe('C:/Program Files/CMake/bin/cmake.exe');
  });

  it('拒绝不支持的生成器', () => {
    const r = cmakeArgsFromCache(CACHE.replace('Visual Studio 17 2022', 'Xcode'), CO, 'x');
    expect('error' in r && r.error).toMatch(/"Xcode"/);
    expect('error' in cmakeArgsFromCache(CACHE.replace('Visual Studio 17 2022', 'Ninja'), CO, 'x')).toBe(false);
    expect('error' in cmakeArgsFromCache('GGML_CUDA:BOOL=ON', CO, 'x')).toBe(true);
  });

  it('识别上游 remote 的 https 与 ssh 形式', () => {
    for (const u of [
      'https://github.com/ggml-org/llama.cpp',
      'https://github.com/ggml-org/llama.cpp.git',
      'https://github.com/ggml-org/llama.cpp/',
      'git@github.com:ggml-org/llama.cpp.git',
      'git@github.com:ggml-org/llama.cpp',
      'ssh://git@github.com/ggml-org/llama.cpp.git',
      'HTTPS://GitHub.com/GGML-org/llama.cpp.git',
    ]) {
      expect(isUpstreamUrl(u)).toBe(true);
    }
    for (const u of [
      'https://github.com/speedyrulz/llama.cpp',
      'https://github.com/ggml-org/llama.cpp-fork',
      'https://gitlab.com/ggml-org/llama.cpp',
      'https://github.com/ggml-org/whisper.cpp',
    ]) {
      expect(isUpstreamUrl(u)).toBe(false);
    }
  });

  it('解析 CMakeCache、remotes、构建配置与源码目录', () => {
    expect(parseCMakeCache(CACHE).some((e) => e.name === 'GGML_CUDA' && e.value === 'ON')).toBe(true);
    const remotes = parseRemotes(
      'origin\thttps://github.com/x/llama.cpp (fetch)\nupstream\tgit@github.com:ggml-org/llama.cpp.git (fetch)\n',
    );
    expect(remotes.get('upstream')).toBe('git@github.com:ggml-org/llama.cpp.git');
    expect(buildConfigOf('bin\\Release')).toEqual({ config: 'Release', exeRel: path.join('bin', 'Release') });
    expect(buildConfigOf('bin', false, 'Debug')).toEqual({ config: 'Debug', exeRel: 'bin' });
    const files = new Set([
      'C:\\ll\\.git',
      'C:\\ll\\CMakeLists.txt',
      'C:\\ll\\include\\llama.h',
      'C:\\ll\\ggml\\CMakeLists.txt',
      'C:\\ll\\build-cuda\\CMakeCache.txt',
    ]);
    const exists = (p: string): boolean => files.has(p);
    const located = locateCheckout('C:\\ll\\build-cuda\\bin\\Release\\llama-server.exe', exists, CACHE);
    expect('error' in located).toBe(false);
    if (!('error' in located)) {
      expect(located.buildDir).toBe('C:\\ll\\build-cuda');
      expect(located.checkout).toBe('C:\\ll');
    }
    const vs = findVcvars(
      'C:\\VS\\VC\\Tools\\MSVC\\14.44.35207\\bin\\Hostx64\\x64\\cl.exe',
      (p) => p === 'C:\\VS\\VC\\Auxiliary\\Build\\vcvars64.bat',
      (p) => p,
    );
    expect(vs).toEqual({
      bat: 'C:\\VS\\VC\\Auxiliary\\Build\\vcvars64.bat',
      version: '14.44.35207',
    });
  });
});
