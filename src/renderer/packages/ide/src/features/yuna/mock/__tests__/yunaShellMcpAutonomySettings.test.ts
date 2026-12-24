// info yunaShellMock MCP 自主安装设置通道契约测试
// info 覆盖：平台环境读写转发宿主端点、浏览器环境显式失败且不发起请求

import { createYunaShellMock } from '../../../../../../agent-chat/src/mock/yunaShellMock';

/** axiosInstance mock：post 行为由用例定制 */
const mockPost = jest.fn();

// info mock axiosInstance（postNodeServer 依赖，仅验证转发 URL/载荷与降级语义）
jest.mock('../../../../../../agent-chat/src/vendor/renderer/packages/ide/src/config/setupAxios', () => ({
  axiosInstance: { post: (...args: unknown[]) => mockPost(...args) },
}));

/** 注入平台 electron 环境（getPlatformElectron 判定依据） */
const installPlatformElectron = (): void => {
  (window as unknown as { electron?: unknown }).electron = {
    ipcRenderer: {
      invokeMessage: jest.fn(),
      sendMessage: jest.fn(),
      on: jest.fn(),
      off: jest.fn(),
    },
  };
};

describe('yunaShellMock MCP 自主安装设置通道', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    delete (window as unknown as { electron?: unknown }).electron;
  });

  afterEach(() => {
    delete (window as unknown as { electron?: unknown }).electron;
  });

  it('平台环境：读取映射宿主 /mcp/get-builtin-settings', async () => {
    installPlatformElectron();
    const settings = {
      enabled: true,
      whitelist: { packages: ['foo'], urls: [], commands: ['npx'] },
    };
    mockPost.mockResolvedValue({ data: { data: settings } });

    const shell = createYunaShellMock();
    const result = (await shell.invoke('mcp:getBuiltinSettings')) as {
      ok?: boolean;
      settings?: unknown;
    };

    expect(mockPost).toHaveBeenCalledWith('/mcp/get-builtin-settings', {});
    expect(result).toEqual({ ok: true, settings });
  });

  it('平台环境：保存映射宿主 /mcp/set-builtin-settings 并回传归一结果', async () => {
    installPlatformElectron();
    const payload = {
      enabled: true,
      whitelist: { packages: [' foo '], urls: [], commands: [] },
    };
    const normalized = {
      enabled: true,
      whitelist: { packages: ['foo'], urls: [], commands: [] },
    };
    mockPost.mockResolvedValue({ data: { data: normalized } });

    const shell = createYunaShellMock();
    const result = (await shell.invoke('mcp:setBuiltinSettings', payload)) as {
      ok?: boolean;
      settings?: unknown;
    };

    expect(mockPost).toHaveBeenCalledWith('/mcp/set-builtin-settings', {
      settings: payload,
    });
    expect(result).toEqual({ ok: true, settings: normalized });
  });

  it('浏览器 mock 环境：读写显式失败且不发起请求', async () => {
    const shell = createYunaShellMock();
    const read = (await shell.invoke('mcp:getBuiltinSettings')) as { ok?: boolean };
    const write = (await shell.invoke('mcp:setBuiltinSettings', {
      enabled: true,
      whitelist: { packages: [], urls: [], commands: [] },
    })) as { ok?: boolean };

    expect(mockPost).not.toHaveBeenCalled();
    expect(read.ok).toBe(false);
    expect(write.ok).toBe(false);
  });
});
