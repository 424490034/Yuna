// info Antigravity 启动准备测试（模型地址格式化 + 隔离 settings 写入 + 安全校验）

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as nodePath from 'node:path';

jest.mock('electron', () => ({
  app: { getPath: jest.fn() },
}));

jest.mock('../../../logger', () => ({
  aiLogger: { warn: jest.fn(), info: jest.fn(), error: jest.fn() },
}));

import { app } from 'electron';

import {
  prepareAntigravityLaunch,
} from '../antigravity';
import { isShellSafeModelId } from '../shellQuote';

const mockedGetPath = app.getPath as jest.Mock;

// info 隔离 settings.json 路径（userData/CodeCli/Antigravity/antigravity-cli/settings.json）
function settingsPathFor(root: string): string {
  return nodePath.join(root, 'CodeCli', 'Antigravity', 'antigravity-cli', 'settings.json');
}

describe('prepareAntigravityLaunch', () => {
  let tmpRoot: string;

  beforeEach(() => {
    tmpRoot = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'antigravity-test-'));
    mockedGetPath.mockReturnValue(tmpRoot);
  });

  afterEach(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
    jest.clearAllMocks();
  });

  const resolved = {
    apiKey: 'sk-real',
    baseUrl: 'https://api.example.com/v1beta',
    model: 'gemini-2.5-pro',
    providerName: 'P',
  };

  it('直连模式：env 注入 key 与去版本段 baseUrl，model 保持裸 id', () => {
    const config = prepareAntigravityLaunch({
      providerId: 'p1',
      resolved,
      gateway: false,
      isShellSafeModelId,
    });
    expect(config.env.GEMINI_API_KEY).toBe('sk-real');
    // info @google/genai 自行追加 /v1beta，启动 env 去掉末尾版本段
    expect(config.env.GOOGLE_GEMINI_BASE_URL).toBe('https://api.example.com');
    expect(config.model).toBe('gemini-2.5-pro');
  });

  it('网关模式：env 指向网关，model 转 gemini-api 地址格式', () => {
    const config = prepareAntigravityLaunch({
      providerId: 'p1',
      resolved,
      gateway: true,
      isShellSafeModelId,
      gatewayRuntime: { baseUrl: 'http://127.0.0.1:9100', apiKey: 'gw-key' },
    });
    expect(config.env.GEMINI_API_KEY).toBe('gw-key');
    expect(config.env.GOOGLE_GEMINI_BASE_URL).toBe('http://127.0.0.1:9100');
    expect(config.model).toBe('gemini-api://p1/models/gemini-2.5-pro');
  });

  // info flash 结尾模型名会被 gemini 系 CLI 改写成默认模型：网关地址追加哨兵后缀规避
  it('网关模式下 flash 模型追加哨兵后缀', () => {
    const config = prepareAntigravityLaunch({
      providerId: 'p1',
      resolved: { ...resolved, model: 'gemini-2.5-flash' },
      gateway: true,
      isShellSafeModelId,
      gatewayRuntime: { baseUrl: 'http://127.0.0.1:9100', apiKey: 'gw-key' },
    });
    expect(config.model).toBe('gemini-api://p1/models/gemini-2.5-flash@yuan');
  });

  it('直连模式 flash 模型不追加哨兵（真实模型名不可改写）', () => {
    const config = prepareAntigravityLaunch({
      providerId: 'p1',
      resolved: { ...resolved, model: 'gemini-2.5-flash' },
      gateway: false,
      isShellSafeModelId,
    });
    expect(config.model).toBe('gemini-2.5-flash');
  });

  it('模型目录 id（provider/model）剥离前缀后再格式化', () => {
    const config = prepareAntigravityLaunch({
      providerId: 'p1',
      resolved: { ...resolved, model: 'p1/gemini-2.5-pro' },
      gateway: true,
      isShellSafeModelId,
      gatewayRuntime: { baseUrl: 'http://127.0.0.1:9100', apiKey: 'gw-key' },
    });
    expect(config.model).toBe('gemini-api://p1/models/gemini-2.5-pro');
  });

  it('providerId 含 /models/ 分隔符时抛错（网关地址无法唯一回拆）', () => {
    expect(() =>
      prepareAntigravityLaunch({
        providerId: 'a/models/b',
        resolved,
        gateway: true,
        isShellSafeModelId,
        gatewayRuntime: { baseUrl: 'http://127.0.0.1:9100', apiKey: 'gw-key' },
      }),
    ).toThrow(/cannot be addressed by antigravity-cli/);
  });

  it('不安全模型 id 抛错且不写隔离 settings', () => {
    const before = fs.existsSync(settingsPathFor(tmpRoot));
    expect(() =>
      prepareAntigravityLaunch({
        providerId: 'p1',
        resolved: { ...resolved, model: 'x; rm -rf' },
        gateway: false,
        isShellSafeModelId,
      }),
    ).toThrow(/Unsupported model id/);
    expect(fs.existsSync(settingsPathFor(tmpRoot))).toBe(before);
  });

  it('写入隔离 settings.json（modelProvider=gemini）并保留既有键', () => {
    const settingsPath = settingsPathFor(tmpRoot);
    fs.mkdirSync(nodePath.dirname(settingsPath), { recursive: true });
    fs.writeFileSync(settingsPath, JSON.stringify({ theme: 'dark' }));

    prepareAntigravityLaunch({
      providerId: 'p1',
      resolved,
      gateway: false,
      isShellSafeModelId,
    });

    const settings = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
    expect(settings.modelProvider).toBe('gemini');
    expect(settings.theme).toBe('dark');
  });

  // info 原子写入：成功替换后目录内不残留临时文件
  it('原子写入：替换完成后不残留临时文件', () => {
    prepareAntigravityLaunch({
      providerId: 'p1',
      resolved,
      gateway: false,
      isShellSafeModelId,
    });
    const settingsDir = nodePath.dirname(settingsPathFor(tmpRoot));
    const leftovers = fs.readdirSync(settingsDir).filter((name) => name.includes('.tmp-'));
    expect(leftovers).toEqual([]);
  });

  it('settings.json 内容非法（非对象）时抛错不覆盖', () => {
    const settingsPath = settingsPathFor(tmpRoot);
    fs.mkdirSync(nodePath.dirname(settingsPath), { recursive: true });
    fs.writeFileSync(settingsPath, '"broken"');
    expect(() =>
      prepareAntigravityLaunch({
        providerId: 'p1',
        resolved,
        gateway: false,
        isShellSafeModelId,
      }),
    ).toThrow(/Failed to read Antigravity CLI settings/);
  });

  it('缺少 apiKey 时抛错', () => {
    expect(() =>
      prepareAntigravityLaunch({
        providerId: 'p1',
        resolved: { ...resolved, apiKey: null },
        gateway: false,
        isShellSafeModelId,
      }),
    ).toThrow(/requires an API key/);
  });

  it('网关模式缺网关运行时抛错', () => {
    expect(() =>
      prepareAntigravityLaunch({
        providerId: 'p1',
        resolved,
        gateway: true,
        isShellSafeModelId,
        gatewayRuntime: null,
      }),
    ).toThrow(/网关未就绪/);
  });
});
