// info 故障场景验收测试：网络离线可诊断、MCP 断连可诊断并重连、重连失败可回传原因

import { promises as dns } from 'node:dns';

import { getMcpList, restartMcpServer } from '../../../../aiRuntime/mcp/McpService';
import { mcpServersCheck } from '../mcpServers';
import { networkOnlineCheck } from '../networkOnline';

jest.mock('../../../../aiRuntime/mcp/McpService', () => ({
  getMcpList: jest.fn(),
  restartMcpServer: jest.fn(),
}));

const mockList = getMcpList as jest.Mock;
const mockRestart = restartMcpServer as jest.Mock;

describe('DG4 故障场景', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    jest.clearAllMocks();
  });

  it('网络全部探测失败时给出离线结论', async () => {
    jest.spyOn(dns, 'resolve').mockRejectedValue(new Error('offline'));
    const outcome = await networkOnlineCheck.run({} as never);
    expect(outcome).toMatchObject({
      status: 'warn',
      attribution: 'transient',
      detail: { variant: 'offline' },
    });
  });

  it('MCP 断连时给出定向重连动作，重连成功判定修复', async () => {
    mockList.mockResolvedValue({
      runtimes: { 'server-a': { serverId: 'server-a', status: 'crashed', error: 'process exited' } },
    });
    const outcome = await mcpServersCheck.run({} as never);
    expect(outcome).toMatchObject({
      status: 'warn',
      detail: { variant: 'server_errors', params: { count: 1 } },
      actions: [{ kind: 'fix', fixId: 'restart', target: 'server-a' }],
    });
    mockRestart.mockResolvedValue({ serverId: 'server-a', status: 'connected' });
    await expect(mcpServersCheck.fixes.restart({ target: 'server-a' } as never)).resolves.toEqual({
      status: 'fixed',
    });
  });

  it('MCP 重连后仍异常时回传失败原因', async () => {
    mockRestart.mockResolvedValue({ serverId: 'server-a', status: 'error', error: 'handshake failed' });
    await expect(mcpServersCheck.fixes.restart({ target: 'server-a' } as never)).resolves.toMatchObject({
      status: 'failed',
      message: expect.stringContaining('handshake failed'),
    });
  });
});
