/**
 * 本地 LLM 模块安装器定向测试。
 *
 * 传输函数全部 mock 为下载中心实现，覆盖：成功切换、哈希不一致、镜像失败、
 * 取消、续传恢复、旧版本保留、配置更新失败、并发去重与分发清单校验。
 *
 * @jest-environment node
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type {
  LocalLlmModuleSelection,
  LocalLlmResult,
  ResolvedLocalLlmModule,
} from '../../../../shared/localLlm/contracts';

// mock 下载中心传输函数，保留下载批次实现用于断言批次上下文
jest.mock('../../aiRuntime/downloadCenter/aria2Download', () => {
  // mock 的取消错误类型，与安装器引用保持同一模块身份
  class DownloadCenterAbortedError extends Error {
    constructor() {
      super('download cancelled');
      this.name = 'DownloadCenterAbortedError';
    }
  }
  return {
    aria2DownloadToFile: jest.fn(),
    DownloadCenterAbortedError,
  };
});

// 下载中心就绪等待由安装器显式调用，定向测试中直接视为已就绪
jest.mock('../../aiRuntime/downloadCenter/aria2Task', () => ({
  ensureDownloadCenterReady: jest.fn(async () => ({})),
}));

import {
  aria2DownloadToFile,
  DownloadCenterAbortedError,
} from '../../aiRuntime/downloadCenter/aria2Download';
import { getDownloadGroup } from '../../aiRuntime/downloadCenter/downloadGroup';
import {
  LOCAL_LLM_MODULE_DOWNLOAD_SOURCE,
  LocalLlmModuleInstaller,
  type LocalLlmModuleActivation,
  type LocalLlmModuleDistribution,
  type LocalLlmModuleInstallerHost,
  type LocalLlmModuleInstallProgress,
  type LocalLlmModuleInstallRequest,
} from '../LocalLlmModuleInstaller';
import {
  TEST_HOST,
  TEST_MODULE_ID,
  TEST_MODULE_VERSION,
  makeDistribution,
  makeResolvedModule,
  sha256Hex,
  testFileUrls,
  type TestFileSpec,
} from './helpers/localLlmModuleInstallerFixture';

// 安装器调用下载中心传输函数的参数类型
type DownloadParams = Parameters<typeof aria2DownloadToFile>[0];

// 下载中心传输函数的返回类型
type DownloadOutcome = Awaited<ReturnType<typeof aria2DownloadToFile>>;

// 当前用例配置的下载行为
type DownloadHandler = (params: DownloadParams) => Promise<DownloadOutcome>;

// 注入的模块验证端口类型
type ResolvePort = (
  selection: LocalLlmModuleSelection,
) => Promise<LocalLlmResult<ResolvedLocalLlmModule>>;

// 注入的配置更新端口类型
type ActivatePort = (activation: LocalLlmModuleActivation) => Promise<LocalLlmResult<void>>;

// 下载中心传输函数 mock 的强类型引用
const mockedDownload = aria2DownloadToFile as jest.MockedFunction<typeof aria2DownloadToFile>;

// 每个用例独立的临时根目录
let tempRoot = '';

// 每个用例的安装根目录
let installRoot = '';

// 当前模块版本的最终版本目录
let finalModuleDir = '';

// 当前模块版本的固定暂存目录
let stagingModuleDir = '';

// 当前用例配置的下载行为
let downloadHandler: DownloadHandler = async () => {
  throw new Error('测试未配置下载行为');
};

beforeEach(() => {
  tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'local-llm-installer-'));
  installRoot = path.join(tempRoot, 'modules');
  finalModuleDir = path.join(installRoot, TEST_MODULE_ID, TEST_MODULE_VERSION);
  stagingModuleDir = path.join(
    installRoot,
    '.staging',
    TEST_MODULE_ID,
    TEST_MODULE_VERSION,
  );
  mockedDownload.mockReset();
  mockedDownload.mockImplementation((params) => {
    // 当前下载调用所处的下载批次上下文
    const ambientGroup = getDownloadGroup();
    expect(ambientGroup?.id).toBe(params.group?.id);
    expect(ambientGroup?.source).toBe(LOCAL_LLM_MODULE_DOWNLOAD_SOURCE);
    expect(params.source).toBe(LOCAL_LLM_MODULE_DOWNLOAD_SOURCE);
    return downloadHandler(params);
  });
  downloadHandler = async () => {
    throw new Error('测试未配置下载行为');
  };
});

afterEach(() => {
  mockedDownload.mockReset();
  fs.rmSync(tempRoot, { recursive: true, force: true });
});

// 测试端口集合
interface TestPorts {
  // 解析验证端口 mock
  resolveModule: jest.MockedFunction<ResolvePort>;
  // 配置更新端口 mock
  activateModule: jest.MockedFunction<ActivatePort>;
  // 成功激活记录
  activations: LocalLlmModuleActivation[];
}

// 构造默认成功的验证与激活端口，可选覆盖任一实现
function createPorts(overrides?: {
  resolveModule?: ResolvePort;
  activateModule?: ActivatePort;
}): TestPorts {
  // 成功激活记录
  const activations: LocalLlmModuleActivation[] = [];
  // 默认验证端口返回最小解析结果
  const resolveModule: jest.MockedFunction<ResolvePort> = jest.fn(
    overrides?.resolveModule ??
      (async (selection): Promise<LocalLlmResult<ResolvedLocalLlmModule>> => ({
        ok: true,
        value: makeResolvedModule(selection),
      })),
  );
  // 默认配置更新端口只在成功后记录激活
  const activateModule: jest.MockedFunction<ActivatePort> = jest.fn(
    overrides?.activateModule ??
      (async (activation): Promise<LocalLlmResult<void>> => {
        activations.push(activation);
        return { ok: true, value: undefined };
      }),
  );
  return { resolveModule, activateModule, activations };
}

// 构造使用当前临时安装根目录的安装器
function createInstaller(input: {
  distribution: LocalLlmModuleDistribution;
  ports: TestPorts;
  host?: LocalLlmModuleInstallerHost;
  onProgress?: (progress: LocalLlmModuleInstallProgress) => void;
}): LocalLlmModuleInstaller {
  return new LocalLlmModuleInstaller({
    installRoot,
    distribution: input.distribution,
    host: input.host ?? TEST_HOST,
    resolveModule: input.ports.resolveModule,
    activateModule: input.ports.activateModule,
    onProgress: input.onProgress,
  });
}

// 三个文件的默认分发内容：清单、入口二进制与说明文件
const TEST_FILES: TestFileSpec[] = [
  { path: 'local-llm-module.json', content: '{"fixture":"manifest"}' },
  { path: 'bin/engine.bin', content: 'engine-binary-content' },
  { path: 'README.txt', content: 'readme-content' },
];

// 为给定文件生成写入内容的下载行为
function createContentDownloadHandler(files: readonly TestFileSpec[]): DownloadHandler {
  // URL 到内容的映射
  const contents = new Map<string, string>();
  for (const file of files) {
    for (const url of testFileUrls(file)) {
      contents.set(url, file.content);
    }
  }
  return async (params) => {
    // 首个镜像地址对应的测试内容
    const content = contents.get(params.urls[0]);
    if (content === undefined) {
      throw new Error(`测试未提供镜像内容: ${params.urls[0]}`);
    }
    fs.mkdirSync(path.dirname(params.dest), { recursive: true });
    fs.writeFileSync(params.dest, content, 'utf8');
    // 写入的字节数
    const loaded = Buffer.byteLength(content);
    params.onProgress?.({ loaded, total: loaded, percent: 100 });
    return { url: params.urls[0], loaded, total: loaded };
  };
}

// 创建旧版本目录与旧配置激活信息，供旧版本保留用例使用
function createOldVersion(input: { version: string; content: string }): {
  moduleDir: string;
  activation: LocalLlmModuleActivation;
} {
  // 旧版本目录
  const moduleDir = path.join(installRoot, TEST_MODULE_ID, input.version);
  fs.mkdirSync(moduleDir, { recursive: true });
  fs.writeFileSync(path.join(moduleDir, 'old.bin'), input.content, 'utf8');
  return {
    moduleDir,
    activation: {
      moduleId: TEST_MODULE_ID,
      moduleVersion: input.version,
      moduleRoot: moduleDir,
      selection: { kind: 'folder', path: moduleDir },
    },
  };
}

describe('LocalLlmModuleInstaller', () => {
  it('通过下载中心完成下载、哈希校验与端口验证后才提交版本并激活配置', async () => {
    // 当前用例的测试文件
    const files = TEST_FILES.map((file) => ({ ...file }));
    // 受信分发清单
    const distribution = makeDistribution(files);
    // 按 URL 写入内容的下载行为
    downloadHandler = createContentDownloadHandler(files);
    // 事件顺序记录
    const events: string[] = [];
    // 进度事件记录
    const progress: LocalLlmModuleInstallProgress[] = [];
    // 默认端口
    const ports = createPorts();
    ports.resolveModule.mockImplementation(async (selection) => {
      events.push(`resolve:${selection.kind}`);
      expect(selection.path).toBe(stagingModuleDir);
      for (const file of files) {
        expect(fs.existsSync(path.join(selection.path, file.path))).toBe(true);
      }
      return { ok: true, value: makeResolvedModule(selection) };
    });
    ports.activateModule.mockImplementation(async (activation) => {
      events.push('activate');
      ports.activations.push(activation);
      expect(activation.moduleRoot).toBe(finalModuleDir);
      expect(activation.selection).toEqual({ kind: 'folder', path: finalModuleDir });
      for (const file of files) {
        expect(fs.readFileSync(path.join(finalModuleDir, file.path), 'utf8')).toBe(file.content);
      }
      expect(fs.existsSync(stagingModuleDir)).toBe(false);
      return { ok: true, value: undefined };
    });
    // 原始下载行为，用于包裹事件记录
    const originalHandler = downloadHandler;
    downloadHandler = async (params) => {
      // 当前下载文件的相对路径
      const relativePath = path
        .relative(stagingModuleDir, params.dest)
        .split(path.sep)
        .join('/');
      events.push(`download:${relativePath}`);
      return originalHandler(params);
    };
    // 使用当前用例端口的安装器
    const installer = createInstaller({
      distribution,
      ports,
      onProgress: (item) => progress.push(item),
    });
    // 安装结果
    const result = await installer.install({
      moduleId: TEST_MODULE_ID,
      moduleVersion: TEST_MODULE_VERSION,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.moduleId).toBe(TEST_MODULE_ID);
      expect(result.value.moduleVersion).toBe(TEST_MODULE_VERSION);
      expect(result.value.moduleRoot).toBe(finalModuleDir);
      expect(result.value.selection).toEqual({ kind: 'folder', path: finalModuleDir });
      expect(result.value.reusedExisting).toBe(false);
    }
    expect(events).toEqual([
      'download:local-llm-module.json',
      'download:bin/engine.bin',
      'download:README.txt',
      'resolve:folder',
      'activate',
    ]);
    expect(ports.resolveModule).toHaveBeenCalledTimes(1);
    expect(ports.activateModule).toHaveBeenCalledTimes(1);
    expect(ports.activations).toHaveLength(1);
    expect(mockedDownload).toHaveBeenCalledTimes(files.length);
    for (let index = 0; index < files.length; index += 1) {
      // 第 index 次下载调用的参数
      const call = mockedDownload.mock.calls[index][0];
      expect(call.urls).toEqual(testFileUrls(files[index]));
      expect(call.source).toBe(LOCAL_LLM_MODULE_DOWNLOAD_SOURCE);
      expect(call.group).toMatchObject({
        kind: 'local-model',
        source: LOCAL_LLM_MODULE_DOWNLOAD_SOURCE,
      });
      expect(call.group?.title).toContain(TEST_MODULE_ID);
      expect(call.dest).toBe(path.join(stagingModuleDir, files[index].path));
      expect(call.signal).toBeInstanceOf(AbortSignal);
    }
    expect(progress[0]?.phase).toBe('preparing');
    expect(progress.at(-1)?.phase).toBe('completed');
    expect(
      progress.some((item) => item.phase === 'downloading' && item.download?.percent === 100),
    ).toBe(true);
    expect(
      progress.some((item) => item.phase === 'validating' && item.filePath === null),
    ).toBe(true);
    expect(progress.every((item) => !path.isAbsolute(item.filePath ?? ''))).toBe(true);
  });

  it('哈希不一致时不调用验证与激活端口，保留旧版本并清理损坏文件', async () => {
    // 旧有效版本
    const oldVersion = createOldVersion({ version: '0.9.0', content: 'old-valid-content' });
    // 当前有效配置，只有激活端口成功时才会更新
    let active = oldVersion.activation;
    // 被篡改的下载内容
    const tamperedContent = 'tampered-content';
    // 测试文件：第二个文件的哈希与下载内容不一致
    const files: TestFileSpec[] = [
      { path: 'local-llm-module.json', content: '{"fixture":"manifest"}' },
      { path: 'bin/engine.bin', content: tamperedContent, sha256: sha256Hex('original-content') },
    ];
    // 受信分发清单
    const distribution = makeDistribution(files);
    // 模拟下载中心完成落盘并留下控制文件
    downloadHandler = async (params) => {
      // 当前 dest 对应的文件内容
      const content =
        files.find((file) => path.join(stagingModuleDir, file.path) === params.dest)?.content ??
        '';
      fs.mkdirSync(path.dirname(params.dest), { recursive: true });
      fs.writeFileSync(params.dest, content, 'utf8');
      fs.writeFileSync(`${params.dest}.aria2`, 'control', 'utf8');
      // 下载字节数
      const loaded = Buffer.byteLength(content);
      return { url: params.urls[0], loaded, total: loaded };
    };
    // 默认端口
    const ports = createPorts();
    ports.activateModule.mockImplementation(async (activation) => {
      active = activation;
      return { ok: true, value: undefined };
    });
    // 安装器
    const installer = createInstaller({ distribution, ports });
    // 安装结果
    const result = await installer.install({
      moduleId: TEST_MODULE_ID,
      moduleVersion: TEST_MODULE_VERSION,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.fault.code).toBe('module_file_hash_mismatch');
      expect(result.fault.detail).toMatchObject({ file_path: 'bin/engine.bin' });
    }
    expect(ports.resolveModule).not.toHaveBeenCalled();
    expect(ports.activateModule).not.toHaveBeenCalled();
    expect(active.moduleVersion).toBe('0.9.0');
    expect(active.moduleRoot).toBe(oldVersion.moduleDir);
    expect(fs.readFileSync(path.join(oldVersion.moduleDir, 'old.bin'), 'utf8')).toBe(
      'old-valid-content',
    );
    expect(fs.existsSync(finalModuleDir)).toBe(false);
    expect(fs.existsSync(path.join(stagingModuleDir, 'bin/engine.bin'))).toBe(false);
    expect(fs.existsSync(path.join(stagingModuleDir, 'bin/engine.bin.aria2'))).toBe(false);
  });

  it('将全部镜像原样交给一次下载中心调用，后续镜像成功时可完成安装', async () => {
    // 两个按顺序尝试的镜像地址
    const urls = [
      'https://mirror-a.example.test/engine.bin',
      'https://mirror-b.example.test/engine.bin',
    ];
    // 单文件分发
    const files: TestFileSpec[] = [{ path: 'bin/engine.bin', content: 'mirror-ok-bytes', urls }];
    // 受信分发清单
    const distribution = makeDistribution(files);
    // 记录下载中心内部尝试过的镜像顺序
    const attemptedUrls: string[] = [];
    downloadHandler = async (params) => {
      for (const url of params.urls) {
        attemptedUrls.push(url);
        if (url === urls[1]) {
          fs.mkdirSync(path.dirname(params.dest), { recursive: true });
          fs.writeFileSync(params.dest, files[0].content, 'utf8');
          // 下载字节数
          const loaded = Buffer.byteLength(files[0].content);
          return { url, loaded, total: loaded };
        }
      }
      throw new Error('镜像全部失败');
    };
    // 默认端口
    const ports = createPorts();
    // 安装器
    const installer = createInstaller({ distribution, ports });
    // 安装结果
    const result = await installer.install({
      moduleId: TEST_MODULE_ID,
      moduleVersion: TEST_MODULE_VERSION,
    });
    expect(result.ok).toBe(true);
    expect(attemptedUrls).toEqual(urls);
    expect(mockedDownload).toHaveBeenCalledTimes(1);
    expect(mockedDownload.mock.calls[0][0].urls).toEqual(urls);
    expect(ports.activateModule).toHaveBeenCalledTimes(1);
  });

  it('镜像全部失败时返回 download_failed，保留旧版本与旧配置且不自行重试', async () => {
    // 旧有效版本与旧配置
    const oldVersion = createOldVersion({ version: '0.9.0', content: 'old-valid-content' });
    // 当前有效配置
    let active = oldVersion.activation;
    // 两个镜像地址
    const urls = [
      'https://mirror-a.example.test/engine.bin',
      'https://mirror-b.example.test/engine.bin',
    ];
    // 单文件分发
    const files: TestFileSpec[] = [{ path: 'bin/engine.bin', content: 'new-bytes', urls }];
    // 受信分发清单
    const distribution = makeDistribution(files);
    // 模拟下载中心按顺序尝试全部镜像后再失败
    const attemptedUrls: string[] = [];
    downloadHandler = async (params) => {
      attemptedUrls.push(...params.urls);
      fs.mkdirSync(path.dirname(params.dest), { recursive: true });
      fs.writeFileSync(params.dest, 'partial', 'utf8');
      fs.writeFileSync(`${params.dest}.aria2`, 'control', 'utf8');
      throw new Error('镜像全部失败');
    };
    // 默认端口，激活成功时更新 active
    const ports = createPorts();
    ports.activateModule.mockImplementation(async (activation) => {
      active = activation;
      return { ok: true, value: undefined };
    });
    // 安装器
    const installer = createInstaller({ distribution, ports });
    // 安装结果
    const result = await installer.install({
      moduleId: TEST_MODULE_ID,
      moduleVersion: TEST_MODULE_VERSION,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.fault.code).toBe('download_failed');
    }
    expect(attemptedUrls).toEqual(urls);
    expect(mockedDownload).toHaveBeenCalledTimes(1);
    expect(ports.resolveModule).not.toHaveBeenCalled();
    expect(ports.activateModule).not.toHaveBeenCalled();
    expect(active.moduleVersion).toBe('0.9.0');
    expect(active.moduleRoot).toBe(oldVersion.moduleDir);
    expect(fs.readFileSync(path.join(oldVersion.moduleDir, 'old.bin'), 'utf8')).toBe(
      'old-valid-content',
    );
    expect(fs.existsSync(finalModuleDir)).toBe(false);
    // 暂存文件与下载中心控制文件保留给下次续传
    const stagingFile = path.join(stagingModuleDir, 'bin/engine.bin');
    expect(fs.readFileSync(stagingFile, 'utf8')).toBe('partial');
    expect(fs.existsSync(`${stagingFile}.aria2`)).toBe(true);
  });

  it('取消下载时返回 download_cancelled，不验证也不激活，并保留暂存用于续传', async () => {
    // 单文件分发
    const files: TestFileSpec[] = [{ path: 'bin/engine.bin', content: 'full-content' }];
    // 受信分发清单
    const distribution = makeDistribution(files);
    // 标记下载已开始的回调
    let markStarted: () => void = () => undefined;
    // 下载已开始的 promise
    const started = new Promise<void>((resolve) => {
      markStarted = resolve;
    });
    // 暂存文件路径
    const stagingFile = path.join(stagingModuleDir, 'bin/engine.bin');
    downloadHandler = async (params) =>
      new Promise<DownloadOutcome>((_resolve, reject) => {
        fs.mkdirSync(path.dirname(params.dest), { recursive: true });
        fs.writeFileSync(params.dest, 'partial', 'utf8');
        fs.writeFileSync(`${params.dest}.aria2`, 'control', 'utf8');
        // 下载被取消时按下载中心错误类型结束
        const onAbort = (): void => {
          reject(new DownloadCenterAbortedError());
        };
        if (!params.signal) {
          throw new Error('下载调用缺少取消信号');
        }
        if (params.signal.aborted) {
          onAbort();
          return;
        }
        params.signal.addEventListener('abort', onAbort, { once: true });
        markStarted();
      });
    // 默认端口
    const ports = createPorts();
    // 安装器
    const installer = createInstaller({ distribution, ports });
    // 调用方取消控制器
    const controller = new AbortController();
    // 进行中的安装
    const pending = installer.install({
      moduleId: TEST_MODULE_ID,
      moduleVersion: TEST_MODULE_VERSION,
      signal: controller.signal,
    });
    await started;
    controller.abort();
    // 安装结果
    const result = await pending;
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.fault.code).toBe('download_cancelled');
    }
    expect(ports.resolveModule).not.toHaveBeenCalled();
    expect(ports.activateModule).not.toHaveBeenCalled();
    expect(fs.readFileSync(stagingFile, 'utf8')).toBe('partial');
    expect(fs.existsSync(`${stagingFile}.aria2`)).toBe(true);
    expect(fs.existsSync(finalModuleDir)).toBe(false);
  });

  it('调用前已取消的信号直接返回取消，不进入下载中心', async () => {
    // 单文件分发
    const files: TestFileSpec[] = [{ path: 'bin/engine.bin', content: 'content' }];
    // 受信分发清单
    const distribution = makeDistribution(files);
    downloadHandler = createContentDownloadHandler(files);
    // 默认端口
    const ports = createPorts();
    // 安装器
    const installer = createInstaller({ distribution, ports });
    // 预先取消的控制器
    const controller = new AbortController();
    controller.abort();
    // 安装结果
    const result = await installer.install({
      moduleId: TEST_MODULE_ID,
      moduleVersion: TEST_MODULE_VERSION,
      signal: controller.signal,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.fault.code).toBe('download_cancelled');
    }
    expect(mockedDownload).not.toHaveBeenCalled();
    expect(ports.resolveModule).not.toHaveBeenCalled();
    expect(ports.activateModule).not.toHaveBeenCalled();
  });

  it('下载失败后保留同一暂存路径与控制文件，下次安装由下载中心续传', async () => {
    // 完整文件内容
    const fullContent = '0123456789abcdef';
    // 单文件分发
    const files: TestFileSpec[] = [{ path: 'bin/engine.bin', content: fullContent }];
    // 受信分发清单
    const distribution = makeDistribution(files);
    // 首次下载已写入的前半段长度
    const partialLength = 8;
    // 首次下载调用使用的暂存路径
    let firstDest = '';
    downloadHandler = async (params) => {
      firstDest = params.dest;
      fs.mkdirSync(path.dirname(params.dest), { recursive: true });
      fs.writeFileSync(params.dest, fullContent.slice(0, partialLength), 'utf8');
      fs.writeFileSync(`${params.dest}.aria2`, 'control', 'utf8');
      throw new Error('网络中断');
    };
    // 默认端口
    const ports = createPorts();
    // 安装器
    const installer = createInstaller({ distribution, ports });
    // 首次安装结果
    const firstResult = await installer.install({
      moduleId: TEST_MODULE_ID,
      moduleVersion: TEST_MODULE_VERSION,
    });
    expect(firstResult.ok).toBe(false);
    if (!firstResult.ok) {
      expect(firstResult.fault.code).toBe('download_failed');
    }
    expect(firstDest).toBe(path.join(stagingModuleDir, 'bin/engine.bin'));
    expect(fs.existsSync(`${firstDest}.aria2`)).toBe(true);
    // 第二次下载模拟下载中心读取控制文件并从断点续传
    downloadHandler = async (params) => {
      expect(params.dest).toBe(firstDest);
      expect(fs.existsSync(`${params.dest}.aria2`)).toBe(true);
      // 已下载的前半段内容
      const existing = fs.readFileSync(params.dest, 'utf8');
      expect(existing).toBe(fullContent.slice(0, partialLength));
      fs.writeFileSync(params.dest, existing + fullContent.slice(partialLength), 'utf8');
      fs.rmSync(`${params.dest}.aria2`, { force: true });
      // 续传完成后的字节数
      const loaded = Buffer.byteLength(fullContent);
      params.onProgress?.({ loaded, total: loaded, percent: 100 });
      return { url: params.urls[0], loaded, total: loaded };
    };
    // 第二次安装结果
    const secondResult = await installer.install({
      moduleId: TEST_MODULE_ID,
      moduleVersion: TEST_MODULE_VERSION,
    });
    expect(secondResult.ok).toBe(true);
    expect(mockedDownload).toHaveBeenCalledTimes(2);
    expect(mockedDownload.mock.calls[1][0].dest).toBe(mockedDownload.mock.calls[0][0].dest);
    expect(fs.readFileSync(path.join(finalModuleDir, 'bin/engine.bin'), 'utf8')).toBe(fullContent);
    expect(ports.activateModule).toHaveBeenCalledTimes(1);
  });

  it('验证端口失败时不激活也不切换配置，旧版本目录与暂存下载均保留', async () => {
    // 旧有效版本与旧配置
    const oldVersion = createOldVersion({ version: '0.9.0', content: 'old-ok' });
    // 当前有效配置
    let active = oldVersion.activation;
    // 当前用例的测试文件
    const files = TEST_FILES.map((file) => ({ ...file }));
    // 受信分发清单
    const distribution = makeDistribution(files);
    downloadHandler = createContentDownloadHandler(files);
    // 验证端口返回签名校验失败
    const ports = createPorts();
    ports.resolveModule.mockImplementation(async () => ({
      ok: false,
      fault: { code: 'module_manifest_signature_invalid', detail: null },
    }));
    ports.activateModule.mockImplementation(async (activation) => {
      active = activation;
      return { ok: true, value: undefined };
    });
    // 安装器
    const installer = createInstaller({ distribution, ports });
    // 安装结果
    const result = await installer.install({
      moduleId: TEST_MODULE_ID,
      moduleVersion: TEST_MODULE_VERSION,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.fault.code).toBe('module_manifest_signature_invalid');
    }
    expect(ports.resolveModule).toHaveBeenCalledTimes(1);
    expect(ports.activateModule).not.toHaveBeenCalled();
    expect(active.moduleVersion).toBe('0.9.0');
    expect(active.moduleRoot).toBe(oldVersion.moduleDir);
    expect(fs.readFileSync(path.join(oldVersion.moduleDir, 'old.bin'), 'utf8')).toBe('old-ok');
    expect(fs.existsSync(finalModuleDir)).toBe(false);
    // 暂存下载仍然存在，便于验证失败后重试
    for (const file of files) {
      expect(fs.existsSync(path.join(stagingModuleDir, file.path))).toBe(true);
    }
  });

  it('配置更新失败时原样返回端口故障，旧配置保留且新版本目录不回滚删除', async () => {
    // 旧有效版本与旧配置
    const oldVersion = createOldVersion({ version: '0.9.0', content: 'old-ok' });
    // 当前有效配置，配置更新失败时保持不变
    const active = oldVersion.activation;
    // 当前用例的测试文件
    const files = TEST_FILES.map((file) => ({ ...file }));
    // 受信分发清单
    const distribution = makeDistribution(files);
    downloadHandler = createContentDownloadHandler(files);
    // 配置更新端口返回写入失败
    const ports = createPorts();
    ports.activateModule.mockImplementation(async () => ({
      ok: false,
      fault: { code: 'config_write_failed', detail: { reason: 'disk_full' } },
    }));
    // 安装器
    const installer = createInstaller({ distribution, ports });
    // 安装结果
    const result = await installer.install({
      moduleId: TEST_MODULE_ID,
      moduleVersion: TEST_MODULE_VERSION,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.fault.code).toBe('config_write_failed');
    }
    expect(ports.resolveModule).toHaveBeenCalledTimes(1);
    expect(ports.activateModule).toHaveBeenCalledTimes(1);
    expect(active.moduleVersion).toBe('0.9.0');
    expect(active.moduleRoot).toBe(oldVersion.moduleDir);
    expect(fs.readFileSync(path.join(oldVersion.moduleDir, 'old.bin'), 'utf8')).toBe('old-ok');
    // 新版本已通过校验，保留在最终目录中供重试激活
    for (const file of files) {
      expect(fs.readFileSync(path.join(finalModuleDir, file.path), 'utf8')).toBe(file.content);
    }
  });

  it('最终版本目录已存在时跳过下载，只验证并激活既有目录', async () => {
    // 已存在的最终版本目录
    const existingFile = path.join(finalModuleDir, 'bin/engine.bin');
    fs.mkdirSync(path.dirname(existingFile), { recursive: true });
    fs.writeFileSync(existingFile, 'existing-valid-content', 'utf8');
    // 单文件分发
    const files: TestFileSpec[] = [
      { path: 'bin/engine.bin', content: 'existing-valid-content' },
    ];
    // 受信分发清单
    const distribution = makeDistribution(files);
    downloadHandler = async () => {
      throw new Error('既有版本不应重新下载');
    };
    // 默认端口
    const ports = createPorts();
    // 安装器
    const installer = createInstaller({ distribution, ports });
    // 安装结果
    const result = await installer.install({
      moduleId: TEST_MODULE_ID,
      moduleVersion: TEST_MODULE_VERSION,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.reusedExisting).toBe(true);
      expect(result.value.moduleRoot).toBe(finalModuleDir);
    }
    expect(mockedDownload).not.toHaveBeenCalled();
    expect(ports.resolveModule).toHaveBeenCalledWith({ kind: 'folder', path: finalModuleDir });
    expect(ports.activateModule).toHaveBeenCalledTimes(1);
  });

  it('相同模块标识与版本的并发安装共享一次下载、验证与激活', async () => {
    // 单文件分发
    const files: TestFileSpec[] = [{ path: 'bin/engine.bin', content: 'concurrent-content' }];
    // 受信分发清单
    const distribution = makeDistribution(files);
    // 放行下载的开关回调
    let releaseDownload: () => void = () => undefined;
    // 下载放行 promise
    const gate = new Promise<void>((resolve) => {
      releaseDownload = resolve;
    });
    // 标记下载已开始的回调
    let markStarted: () => void = () => undefined;
    // 下载已开始的 promise
    const started = new Promise<void>((resolve) => {
      markStarted = resolve;
    });
    // 下载进入次数
    let downloadEntries = 0;
    downloadHandler = async (params) => {
      downloadEntries += 1;
      markStarted();
      await gate;
      fs.mkdirSync(path.dirname(params.dest), { recursive: true });
      fs.writeFileSync(params.dest, files[0].content, 'utf8');
      // 下载字节数
      const loaded = Buffer.byteLength(files[0].content);
      return { url: params.urls[0], loaded, total: loaded };
    };
    // 默认端口
    const ports = createPorts();
    // 安装器
    const installer = createInstaller({ distribution, ports });
    // 第一次安装
    const first = installer.install({ moduleId: TEST_MODULE_ID, moduleVersion: TEST_MODULE_VERSION });
    // 第二次相同目标的安装
    const second = installer.install({
      moduleId: TEST_MODULE_ID,
      moduleVersion: TEST_MODULE_VERSION,
    });
    await started;
    expect(mockedDownload).toHaveBeenCalledTimes(1);
    releaseDownload();
    // 两次安装的结果
    const [firstResult, secondResult] = await Promise.all([first, second]);
    expect(firstResult.ok).toBe(true);
    expect(secondResult.ok).toBe(true);
    expect(secondResult).toBe(firstResult);
    expect(downloadEntries).toBe(1);
    expect(mockedDownload).toHaveBeenCalledTimes(1);
    expect(ports.resolveModule).toHaveBeenCalledTimes(1);
    expect(ports.activateModule).toHaveBeenCalledTimes(1);
  });

  it('单个等待方取消不影响共享安装，剩余等待方继续完成', async () => {
    // 单文件分发
    const files: TestFileSpec[] = [{ path: 'bin/engine.bin', content: 'shared-content' }];
    // 受信分发清单
    const distribution = makeDistribution(files);
    // 放行下载的开关回调
    let releaseDownload: () => void = () => undefined;
    // 下载放行 promise
    const gate = new Promise<void>((resolve) => {
      releaseDownload = resolve;
    });
    // 标记下载已开始的回调
    let markStarted: () => void = () => undefined;
    // 下载已开始的 promise
    const started = new Promise<void>((resolve) => {
      markStarted = resolve;
    });
    downloadHandler = async (params) => {
      markStarted();
      await gate;
      fs.mkdirSync(path.dirname(params.dest), { recursive: true });
      fs.writeFileSync(params.dest, files[0].content, 'utf8');
      // 下载字节数
      const loaded = Buffer.byteLength(files[0].content);
      return { url: params.urls[0], loaded, total: loaded };
    };
    // 默认端口
    const ports = createPorts();
    // 安装器
    const installer = createInstaller({ distribution, ports });
    // 会取消的调用方控制器
    const controller = new AbortController();
    // 带取消信号的首次安装
    const cancelled = installer.install({
      moduleId: TEST_MODULE_ID,
      moduleVersion: TEST_MODULE_VERSION,
      signal: controller.signal,
    });
    // 不带取消信号的共享安装调用
    const survivor = installer.install({
      moduleId: TEST_MODULE_ID,
      moduleVersion: TEST_MODULE_VERSION,
    });
    await started;
    controller.abort();
    // 取消方的安装结果
    const cancelledResult = await cancelled;
    expect(cancelledResult.ok).toBe(false);
    if (!cancelledResult.ok) {
      expect(cancelledResult.fault.code).toBe('download_cancelled');
    }
    // 共享下载信号不应被单个等待方取消
    expect(mockedDownload.mock.calls[0][0].signal?.aborted).toBe(false);
    releaseDownload();
    // 剩余等待方的安装结果
    const survivorResult = await survivor;
    expect(survivorResult.ok).toBe(true);
    expect(mockedDownload).toHaveBeenCalledTimes(1);
    expect(ports.resolveModule).toHaveBeenCalledTimes(1);
    expect(ports.activateModule).toHaveBeenCalledTimes(1);
  });

  it('安装请求中的额外 URL 字段不被采用，传输只使用受信分发清单', async () => {
    // 受信单文件分发
    const files: TestFileSpec[] = [
      {
        path: 'bin/engine.bin',
        content: 'trusted-content',
        urls: ['https://trusted.example.test/engine.bin'],
      },
    ];
    // 受信分发清单
    const distribution = makeDistribution(files);
    downloadHandler = createContentDownloadHandler(files);
    // 默认端口
    const ports = createPorts();
    // 安装器
    const installer = createInstaller({ distribution, ports });
    // 模拟渲染层额外塞入任意 URL 字段
    const request = {
      moduleId: TEST_MODULE_ID,
      moduleVersion: TEST_MODULE_VERSION,
      urls: ['https://untrusted.example.test/payload.bin'],
    } as LocalLlmModuleInstallRequest;
    // 安装结果
    const result = await installer.install(request);
    expect(result.ok).toBe(true);
    expect(mockedDownload).toHaveBeenCalledTimes(1);
    expect(mockedDownload.mock.calls[0][0].urls).toEqual([
      'https://trusted.example.test/engine.bin',
    ]);
    expect(mockedDownload.mock.calls[0][0].urls).not.toContain(
      'https://untrusted.example.test/payload.bin',
    );
  });

  it('拒绝非法模块标识与版本，不发起下载或端口调用', async () => {
    // 单文件分发
    const files: TestFileSpec[] = [{ path: 'bin/engine.bin', content: 'content' }];
    // 受信分发清单
    const distribution = makeDistribution(files);
    downloadHandler = createContentDownloadHandler(files);
    // 默认端口
    const ports = createPorts();
    // 安装器
    const installer = createInstaller({ distribution, ports });
    // 非法模块标识的安装结果
    const invalidId = await installer.install({
      moduleId: '../escape',
      moduleVersion: TEST_MODULE_VERSION,
    });
    // 非法版本号的安装结果
    const invalidVersion = await installer.install({
      moduleId: TEST_MODULE_ID,
      moduleVersion: 'not-a-version',
    });
    expect(invalidId.ok).toBe(false);
    if (!invalidId.ok) {
      expect(invalidId.fault.code).toBe('module_selection_invalid');
    }
    expect(invalidVersion.ok).toBe(false);
    if (!invalidVersion.ok) {
      expect(invalidVersion.fault.code).toBe('module_selection_invalid');
    }
    expect(mockedDownload).not.toHaveBeenCalled();
    expect(ports.resolveModule).not.toHaveBeenCalled();
    expect(ports.activateModule).not.toHaveBeenCalled();
  });

  it('分发清单未命中或平台架构不匹配时返回稳定故障且不下载', async () => {
    // 单文件分发
    const files: TestFileSpec[] = [{ path: 'bin/engine.bin', content: 'content' }];
    downloadHandler = createContentDownloadHandler(files);
    // 默认分发清单
    const distribution = makeDistribution(files);
    // 未命中模块标识的安装器
    const notFoundInstaller = createInstaller({ distribution, ports: createPorts() });
    // 未命中结果
    const notFound = await notFoundInstaller.install({
      moduleId: 'missing-module',
      moduleVersion: TEST_MODULE_VERSION,
    });
    // 平台不匹配的安装器
    const platformInstaller = createInstaller({
      distribution,
      ports: createPorts(),
      host: { platform: 'linux', arch: 'x64' },
    });
    // 平台不匹配结果
    const platform = await platformInstaller.install({
      moduleId: TEST_MODULE_ID,
      moduleVersion: TEST_MODULE_VERSION,
    });
    // 架构不匹配的安装器
    const archInstaller = createInstaller({
      distribution,
      ports: createPorts(),
      host: { platform: 'win32', arch: 'arm64' },
    });
    // 架构不匹配结果
    const arch = await archInstaller.install({
      moduleId: TEST_MODULE_ID,
      moduleVersion: TEST_MODULE_VERSION,
    });
    expect(notFound.ok).toBe(false);
    if (!notFound.ok) {
      expect(notFound.fault.code).toBe('module_not_found');
    }
    expect(platform.ok).toBe(false);
    if (!platform.ok) {
      expect(platform.fault.code).toBe('platform_unsupported');
    }
    expect(arch.ok).toBe(false);
    if (!arch.ok) {
      expect(arch.fault.code).toBe('arch_unsupported');
    }
    expect(mockedDownload).not.toHaveBeenCalled();
  });

  it('拒绝包含越界路径、非法哈希或空镜像列表的分发条目，不发起任何传输', async () => {
    // 违反文件路径约束的分发清单
    const unsafePath = makeDistribution([{ path: '../escape.bin', content: 'content' }]);
    // 违反哈希格式约束的分发清单
    const invalidHash = makeDistribution([
      { path: 'bin/engine.bin', content: 'content', sha256: 'not-a-sha256' },
    ]);
    // 镜像列表为空的分发清单
    const emptyUrls = makeDistribution([
      { path: 'bin/engine.bin', content: 'content', urls: [] },
    ]);
    // 默认下载行为，用于观察是否被调用
    downloadHandler = createContentDownloadHandler([
      { path: 'bin/engine.bin', content: 'content' },
    ]);
    for (const distribution of [unsafePath, invalidHash, emptyUrls]) {
      // 当前清单对应的端口
      const ports = createPorts();
      // 当前清单对应的安装器
      const installer = createInstaller({ distribution, ports });
      // 安装结果
      const result = await installer.install({
        moduleId: TEST_MODULE_ID,
        moduleVersion: TEST_MODULE_VERSION,
      });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.fault.code).toBe('config_invalid');
      }
      expect(ports.resolveModule).not.toHaveBeenCalled();
      expect(ports.activateModule).not.toHaveBeenCalled();
    }
    expect(mockedDownload).not.toHaveBeenCalled();
  });

  it('安装器与分发模块源码中不存在 fetch 或 HTTP 下载调用', () => {
    // 两个安装器源文件的内容，索引 0 为主入口
    const sources = ['LocalLlmModuleInstaller.ts', 'LocalLlmModuleDistribution.ts'].map(
      (fileName) => fs.readFileSync(path.resolve(__dirname, '..', fileName), 'utf8'),
    );
    for (const source of sources) {
      expect(source).not.toMatch(/\bfetch\s*\(/);
      expect(source).not.toMatch(/from\s+['"](?:node:)?https?['"]/);
      expect(source).not.toMatch(/\b(?:axios|got|undici|superagent)\b/);
      expect(source).not.toMatch(/\bhttps?\.(?:request|get)\s*\(/);
    }
    // 安装器必须显式使用下载中心的传输与批次函数
    const installerSource = sources[0];
    expect(installerSource).toContain('aria2DownloadToFile(');
    expect(installerSource).toContain('createDownloadGroup(');
    expect(installerSource).toContain('withDownloadGroup(');
  });
});
