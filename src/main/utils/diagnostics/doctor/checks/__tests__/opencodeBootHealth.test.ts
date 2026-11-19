// info opencode 引导健康检查测试：plugin 段判定 / npx MCP 计数 / 修复备份与复验

import { promises as fs } from 'node:fs';

import { opencodeBootHealthCheck } from '../opencodeBootHealth';
import { readConfigFile, writeConfigFiles, getConfigTargetAbsPath } from '../../../../aiRuntime/codeCli/configWriter';

jest.mock('../../../../aiRuntime/codeCli/configWriter', () => ({
  readConfigFile: jest.fn(),
  writeConfigFiles: jest.fn(),
  getConfigTargetAbsPath: jest.fn(),
}));

const mockRead = readConfigFile as jest.Mock;
const mockWrite = writeConfigFiles as jest.Mock;
const mockAbsPath = getConfigTargetAbsPath as jest.Mock;

// info 构造配置 JSON 文本
function configRaw(config: Record<string, unknown>): string {
  return JSON.stringify(config);
}

// info 构造 npx 下载型 local MCP 段
function npxMcpEntries(count: number): Record<string, unknown> {
  return Object.fromEntries(
    Array.from({ length: count }, (_, index) => [`server-${index}`, { type: 'local', command: ['npx', '-y', `pkg-${index}`] }]),
  );
}

describe('opencode-boot-health run', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('配置不存在时通过', async () => {
    mockRead.mockResolvedValue(null);
    const outcome = await opencodeBootHealthCheck.run({} as never);
    expect(outcome.status).toBe('pass');
  });

  it('配置解析失败时跳过（unreadable）', async () => {
    mockRead.mockResolvedValue('{ broken');
    const outcome = await opencodeBootHealthCheck.run({} as never);
    expect(outcome).toMatchObject({ status: 'skip', detail: { variant: 'unreadable' } });
  });

  it('无插件且 MCP 精简时通过', async () => {
    mockRead.mockResolvedValue(configRaw({ provider: {}, model: 'a/b', mcp: npxMcpEntries(1) }));
    const outcome = await opencodeBootHealthCheck.run({} as never);
    expect(outcome.status).toBe('pass');
  });

  it('存在 plugin 段时告警并提供一键清理动作', async () => {
    mockRead.mockResolvedValue(configRaw({ plugin: ['a@1.0.0', 'b@2.0.0'] }));
    const outcome = await opencodeBootHealthCheck.run({} as never);
    expect(outcome).toMatchObject({
      status: 'warn',
      attribution: 'user-fixable',
      detail: { variant: 'legacy-plugins', params: { pluginCount: 2 } },
      actions: [{ kind: 'fix', fixId: 'cleanup-legacy-plugins' }],
    });
  });

  it('无插件但 npx 下载型 MCP 达阈值时告警（无修复动作）', async () => {
    mockRead.mockResolvedValue(configRaw({ mcp: npxMcpEntries(3) }));
    const outcome = await opencodeBootHealthCheck.run({} as never);
    expect(outcome).toMatchObject({ status: 'warn', detail: { variant: 'npx-mcp-heavy' }, actions: [] });
  });

  it('npx 下载型 MCP 未达阈值时不告警', async () => {
    mockRead.mockResolvedValue(configRaw({ mcp: npxMcpEntries(2) }));
    const outcome = await opencodeBootHealthCheck.run({} as never);
    expect(outcome.status).toBe('pass');
  });
});

describe('opencode-boot-health cleanupLegacyPlugins fix', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockAbsPath.mockResolvedValue('C:/fake/opencode.json');
    jest.spyOn(fs, 'copyFile').mockResolvedValue(undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('配置不存在或解析失败时失败', async () => {
    mockRead.mockResolvedValue(null);
    const fix = opencodeBootHealthCheck.fixes['cleanup-legacy-plugins'];
    await expect(fix({} as never)).resolves.toMatchObject({ status: 'failed' });
    mockRead.mockResolvedValue('{ broken');
    await expect(fix({} as never)).resolves.toMatchObject({ status: 'failed' });
  });

  it('插件清单已为空时失败（不写盘）', async () => {
    mockRead.mockResolvedValue(configRaw({ provider: {} }));
    const fix = opencodeBootHealthCheck.fixes['cleanup-legacy-plugins'];
    await expect(fix({} as never)).resolves.toMatchObject({ status: 'failed', message: '插件清单已为空，无需清理' });
    expect(mockWrite).not.toHaveBeenCalled();
  });

  it('清理成功：先备份、移除 plugin 段、事务写入、复验通过', async () => {
    mockRead
      .mockResolvedValueOnce(configRaw({ plugin: ['a@1.0.0'], provider: { keep: {} } }))
      .mockResolvedValueOnce(configRaw({ provider: { keep: {} } }));
    mockWrite.mockResolvedValue({ ok: true });
    const fix = opencodeBootHealthCheck.fixes['cleanup-legacy-plugins'];
    const outcome = await fix({} as never);
    expect(outcome).toEqual({ status: 'fixed' });
    // info 备份先于写入
    expect(fs.copyFile).toHaveBeenCalledWith('C:/fake/opencode.json', expect.stringContaining('.bak-doctor-'));
    expect(mockWrite).toHaveBeenCalledWith('opencode', [
      { target: 'opencode-config', content: expect.stringContaining('"provider"') },
    ]);
    const written = mockWrite.mock.calls[0][1][0].content as string;
    expect(JSON.parse(written).plugin).toBeUndefined();
    expect(JSON.parse(written).provider).toEqual({ keep: {} });
  });

  it('写入失败时透传失败信息并回滚备份', async () => {
    mockRead.mockResolvedValue(configRaw({ plugin: ['a@1.0.0'] }));
    mockWrite.mockResolvedValue({ ok: false, message: '磁盘不可写' });
    const fix = opencodeBootHealthCheck.fixes['cleanup-legacy-plugins'];
    await expect(fix({} as never)).resolves.toMatchObject({ status: 'failed', message: '磁盘不可写' });
    // info 备份一次 + 回滚一次
    expect(fs.copyFile).toHaveBeenCalledTimes(2);
  });

  it('写后复验发现插件残留时回滚并报告失败', async () => {
    // info 首读有插件，复验读回仍有插件 → 复验失败后恢复备份
    mockRead.mockResolvedValue(configRaw({ plugin: ['a@1.0.0'] }));
    mockWrite.mockResolvedValue({ ok: true });
    const fix = opencodeBootHealthCheck.fixes['cleanup-legacy-plugins'];
    await expect(fix({} as never)).resolves.toMatchObject({
      status: 'failed',
      message: '清理后复验未通过，已回滚',
    });
    expect(fs.copyFile).toHaveBeenCalledTimes(2);
  });

  it('回滚本身失败时给出明确失败信息', async () => {
    mockRead.mockResolvedValue(configRaw({ plugin: ['a@1.0.0'] }));
    mockWrite.mockResolvedValue({ ok: true });
    (fs.copyFile as jest.Mock)
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('restore failed'));
    const fix = opencodeBootHealthCheck.fixes['cleanup-legacy-plugins'];
    await expect(fix({} as never)).resolves.toMatchObject({
      status: 'failed',
      message: '清理后复验未通过，回滚失败',
    });
  });
});
