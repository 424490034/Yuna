/**
 * llama.cpp 构建更新器测试：检查、更新（假 git / cmake / exe）与记录。
 * @jest-environment node
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LlamaBuildUpdater, type CmdResult } from '../llamaBuildUpdater';

// 构造命令结果
function result(stdout = '', code = 0, output = stdout): CmdResult {
  return { code, stdout, output };
}

// 设备输出
const DEVICES = 'Available devices:\n  CUDA0: NVIDIA GeForce RTX 4090 (24563 MiB, 22000 MiB free)\n';

// 准备一个临时测试环境
async function setup(root: string, dirty = false) {
  const checkout = path.join(root, 'llama.cpp');
  const buildFolder = path.join(root, 'build-cuda');
  const exeDir = path.join(buildFolder, 'bin', 'Release');
  await fs.promises.mkdir(path.join(checkout, '.git'), { recursive: true });
  await fs.promises.mkdir(path.join(checkout, 'include'), { recursive: true });
  await fs.promises.mkdir(path.join(checkout, 'ggml'), { recursive: true });
  await fs.promises.mkdir(exeDir, { recursive: true });
  await fs.promises.writeFile(path.join(checkout, 'CMakeLists.txt'), '');
  await fs.promises.writeFile(path.join(checkout, 'include', 'llama.h'), '');
  await fs.promises.writeFile(path.join(checkout, 'ggml', 'CMakeLists.txt'), '');
  await fs.promises.writeFile(path.join(exeDir, 'llama-server.exe'), 'old');
  const cache = [
    `CMAKE_HOME_DIRECTORY:INTERNAL=${checkout}`,
    'CMAKE_GENERATOR:INTERNAL=Visual Studio 17 2022',
    'CMAKE_GENERATOR_PLATFORM:INTERNAL=x64',
    'GGML_CUDA:BOOL=ON',
    'LLAMA_BUILD_SERVER:BOOL=ON',
  ].join('\n');
  await fs.promises.writeFile(path.join(buildFolder, 'CMakeCache.txt'), cache);
  const exe = path.join(exeDir, 'llama-server.exe');
  const runGit = jest.fn(async (args: string[]): Promise<CmdResult> => {
    const key = args.join(' ');
    if (key === 'rev-parse --is-shallow-repository') return result('false\n');
    if (key === 'symbolic-ref --short -q HEAD') return result('master\n');
    if (key === 'status --porcelain --untracked-files=no') return result(dirty ? ' M file\n' : '');
    if (key === 'remote -v') {
      return result('origin\thttps://github.com/ggml-org/llama.cpp.git (fetch)\n');
    }
    if (args[0] === 'fetch' || args[0] === 'merge') return result('');
    if (args[0] === 'merge-base') return result('');
    if (key === 'rev-parse --short=9 HEAD') return result('abc123def\n');
    if (key === 'rev-list --count HEAD') return result('1234\n');
    return result('', 1);
  });
  const runExe = jest.fn(async (file: string, args: string[]): Promise<CmdResult> => {
    if (args[0] === '--version') {
      return file === exe
        ? result('version: 1.0.0-dev (build 1200, commit old123)\n')
        : result('version: 1.0.0-dev (build 1234, commit abc123def)\n');
    }
    return result(DEVICES);
  });
  const runProcess = jest.fn(async (command: string, args: string[], options: { cwd: string }): Promise<CmdResult> => {
    if (args[0] === '--build') {
      const dir = args[1];
      const target = path.join(dir, 'bin', 'Release');
      await fs.promises.mkdir(target, { recursive: true });
      await fs.promises.writeFile(path.join(target, 'llama-server.exe'), 'new');
      return result('built');
    }
    void command;
    void options;
    return result('configured');
  });
  const fetchImpl = jest.fn(async (url: string) => {
    if (url.includes('page=2')) {
      return { ok: true, json: async () => [] } as unknown as Response;
    }
    return { ok: true, json: async () => [{ tag_name: 'b1234' }] } as unknown as Response;
  });
  const setBuildDirectory = jest.fn(async () => undefined);
  const updater = new LlamaBuildUpdater({
    configDir: path.join(root, 'config'),
    getCurrentBuildDirectory: () => exeDir,
    getPinnedBuildDirectories: () => [],
    setBuildDirectory,
    fetchImpl: fetchImpl as unknown as typeof fetch,
    runGit,
    runExe,
    runProcess,
  });
  return { updater, runGit, runExe, runProcess, fetchImpl, setBuildDirectory, buildFolder, checkout, exeDir };
}

// 等待更新结束
async function waitDone(updater: LlamaBuildUpdater): Promise<void> {
  for (let i = 0; i < 200; i += 1) {
    if (!updater.status().running) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('timeout');
}

describe('LlamaBuildUpdater', () => {
  it('检查当前构建并读取最新发布', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'llama-updater-'));
    try {
      const { updater } = await setup(root);
      await updater.init();
      const check = await updater.checkNow();
      expect(check.installedBuild).toBe(1200);
      expect(check.newest).toEqual({ tag: 'b1234', build: 1234 });
      expect(check.updateAvailable).toBe(true);
      expect(check.problem).toBeNull();
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });

  it('工作区有未提交修改时给出问题', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'llama-updater-'));
    try {
      const { updater } = await setup(root, true);
      await updater.init();
      const check = await updater.checkNow();
      expect(check.updateAvailable).toBe(false);
      expect(check.problem).toContain('未提交修改');
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });

  it('更新：fast-forward、构建到新目录、冒烟测试并记录 ready', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'llama-updater-'));
    try {
      const { updater, runGit, runProcess, runExe } = await setup(root);
      await updater.init();
      await updater.start(1234);
      await waitDone(updater);
      const status = updater.status();
      expect(status.outcome?.ok).toBe(true);
      const record = status.records.find((item) => item.build === 1234);
      expect(record?.state).toBe('ready');
      expect(record?.dir).toBe(path.join(root, 'build-cuda-b1234'));
      expect(fs.existsSync(path.join(record?.exeDir as string, 'llama-server.exe'))).toBe(true);
      const gitCalls = runGit.mock.calls.map((call) => (call as unknown as [string[]])[0].join(' '));
      expect(gitCalls).toContain('fetch --no-tags -- origin refs/tags/b1234:refs/tags/b1234');
      expect(gitCalls).toContain('merge --ff-only refs/tags/b1234');
      expect(runProcess.mock.calls.some((call) => (call as unknown as [string, string[]])[1][0] === '--build')).toBe(true);
      expect(runExe.mock.calls.length).toBeGreaterThanOrEqual(4);
      // 持久化记录可重新加载
      const reloaded = new LlamaBuildUpdater({
        configDir: path.join(root, 'config'),
        getCurrentBuildDirectory: () => null,
        getPinnedBuildDirectories: () => [],
        setBuildDirectory: async () => undefined,
      });
      await reloaded.init();
      expect(reloaded.status().records.some((item) => item.build === 1234)).toBe(true);
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });
});
