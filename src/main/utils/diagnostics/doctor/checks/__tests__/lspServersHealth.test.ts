// info LSP 自检测试：总开关关闭跳过 / 启用服务器失败告警 / 全部可用通过

import { getLspStatus } from '../../../../nodeServer/server/ideAsync/lspControlCore';
import { lspServersHealthCheck } from '../lspServersHealth';

jest.mock('../../../../nodeServer/server/ideAsync/lspControlCore', () => ({
  getLspStatus: jest.fn(),
}));

const mockStatus = getLspStatus as jest.Mock;

// info 构造单个语言服务器状态
function server(overrides: Record<string, unknown>): Record<string, unknown> {
  return {
    id: 'typescript',
    displayName: 'TypeScript',
    version: '1.0.0',
    license: 'MIT',
    autoDownload: true,
    status: 'installed',
    installedVersion: '1.0.0',
    enabled: true,
    present: true,
    ...overrides,
  };
}

describe('lsp-servers-health', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('总开关关闭时跳过并提示用户已关闭', async () => {
    mockStatus.mockResolvedValue({ enabled: false, workspaceBridge: false, servers: [] });
    const outcome = await lspServersHealthCheck.run({} as never);
    expect(outcome).toMatchObject({ status: 'skip', detail: { variant: 'disabled' } });
  });

  it('启用中的服务器安装失败时告警并列出服务器标识', async () => {
    mockStatus.mockResolvedValue({
      enabled: true,
      workspaceBridge: false,
      servers: [server({ id: 'python', status: 'failed', error: 'download failed' }), server({})],
    });
    const outcome = await lspServersHealthCheck.run({} as never);
    expect(outcome).toMatchObject({
      status: 'warn',
      attribution: 'user-fixable',
      detail: { variant: 'servers_failed', params: { count: 1 } },
      actions: [],
    });
    expect(outcome.evidence).toEqual(
      expect.arrayContaining([{ key: 'serverId', value: 'python', dataClass: 'public' }]),
    );
    expect(outcome.devMessage).toContain('download failed');
  });

  it('全部启用服务器可用时通过', async () => {
    mockStatus.mockResolvedValue({
      enabled: true,
      workspaceBridge: false,
      servers: [server({}), server({ id: 'python' })],
    });
    const outcome = await lspServersHealthCheck.run({} as never);
    expect(outcome.status).toBe('pass');
  });
});
