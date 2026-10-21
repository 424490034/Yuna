// info 编程 CLI 域诊断检查测试（托管工具健康 / Claude 登录态）

import { BinaryManager } from '../../../binary/BinaryManager';
import { BinaryPreferenceStore } from '../../../nodeServer/store/ai/binaryPreference';
import { checkClaudeLogin } from '../claudeLogin';
import { checkClaudeCodeLogin, checkManagedTools, runCodeCliDoctor } from '../doctor';

jest.mock('../../../binary/BinaryManager', () => ({
  BinaryManager: { getToolSnapshots: jest.fn() },
}));

jest.mock('../../../nodeServer/store/ai/binaryPreference', () => ({
  BinaryPreferenceStore: { getToolStates: jest.fn() },
}));

jest.mock('../claudeLogin', () => ({
  checkClaudeLogin: jest.fn(),
}));

const mockGetToolSnapshots = BinaryManager.getToolSnapshots as jest.Mock;
const mockGetToolStates = BinaryPreferenceStore.getToolStates as jest.Mock;
const mockCheckClaudeLogin = checkClaudeLogin as jest.Mock;

// info 构造工具快照（fact 状态 + 版本）
function snapshots(entries: Record<string, 'applied' | 'broken' | 'absent' | 'unknown'>) {
  return Object.fromEntries(
    Object.entries(entries).map(([name, status]) => [
      name,
      { fact: { status }, version: '1.0.0' },
    ]),
  );
}

describe('checkManagedTools', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetToolStates.mockResolvedValue({});
  });

  it('全部正常时通过', async () => {
    mockGetToolSnapshots.mockResolvedValue(
      snapshots({ 'claude-code': 'applied', opencode: 'applied' }),
    );
    const result = await checkManagedTools();
    expect(result.status).toBe('pass');
    expect(result.id).toBe('managed-tools');
  });

  it('存在状态未知的工具判定清单不完整（fail）', async () => {
    mockGetToolSnapshots.mockResolvedValue(
      snapshots({ 'claude-code': 'unknown' }),
    );
    const result = await checkManagedTools();
    expect(result.status).toBe('fail');
    expect(result.detail).toBe('inventory-incomplete');
    expect(result.tools).toEqual(['claude-code']);
  });

  it('存在安装中的工具时不做损坏判定（warn）', async () => {
    mockGetToolSnapshots.mockResolvedValue(
      snapshots({ 'claude-code': 'broken' }),
    );
    mockGetToolStates.mockResolvedValue({
      'claude-code': { installStatus: 'installing' },
    });
    const result = await checkManagedTools();
    expect(result.status).toBe('warn');
    expect(result.detail).toBe('operation-in-flight');
  });

  it('存在安装损坏的工具（warn + 工具清单 + 版本证据）', async () => {
    mockGetToolSnapshots.mockResolvedValue(
      snapshots({ 'claude-code': 'broken', opencode: 'applied' }),
    );
    const result = await checkManagedTools();
    expect(result.status).toBe('warn');
    expect(result.detail).toBe('broken-install');
    expect(result.tools).toEqual(['claude-code']);
    expect(result.evidence).toEqual([{ key: 'claude-code', value: '1.0.0' }]);
  });

  it('未安装（absent）不计入损坏', async () => {
    mockGetToolSnapshots.mockResolvedValue(snapshots({ opencode: 'absent' }));
    const result = await checkManagedTools();
    expect(result.status).toBe('pass');
  });

  // info 自报版本与安装记录不一致：原生二进制被替换，需提示重装
  it('自报版本与安装记录不一致时告警（version-mismatch）', async () => {
    mockGetToolSnapshots.mockResolvedValue(snapshots({ 'claude-code': 'applied' }));
    mockGetToolStates.mockResolvedValue({
      'claude-code': {
        installStatus: 'installed',
        version: '2.1.235',
        reportedVersion: '2.1.234',
      },
    });
    const result = await checkManagedTools();
    expect(result.status).toBe('warn');
    expect(result.detail).toBe('version-mismatch');
    expect(result.tools).toEqual(['claude-code']);
    expect(result.evidence?.[0]?.value).toContain('2.1.234');
  });

  it('自报版本与安装记录一致时不算不符', async () => {
    mockGetToolSnapshots.mockResolvedValue(snapshots({ 'claude-code': 'applied' }));
    mockGetToolStates.mockResolvedValue({
      'claude-code': {
        installStatus: 'installed',
        version: '2.1.235',
        reportedVersion: '2.1.235',
      },
    });
    const result = await checkManagedTools();
    expect(result.status).toBe('pass');
  });
});

describe('checkClaudeCodeLogin', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('Claude Code 未安装时通过且不探测登录态', async () => {
    mockGetToolSnapshots.mockResolvedValue(snapshots({ 'claude-code': 'absent' }));
    const result = await checkClaudeCodeLogin();
    expect(result.status).toBe('pass');
    expect(mockCheckClaudeLogin).not.toHaveBeenCalled();
  });

  it('已安装且已登录时通过', async () => {
    mockGetToolSnapshots.mockResolvedValue(snapshots({ 'claude-code': 'applied' }));
    mockCheckClaudeLogin.mockResolvedValue({ loggedIn: true, source: 'file' });
    const result = await checkClaudeCodeLogin();
    expect(result.status).toBe('pass');
    expect(result.evidence).toEqual([{ key: 'source', value: 'file' }]);
  });

  it('已安装但未登录时告警', async () => {
    mockGetToolSnapshots.mockResolvedValue(snapshots({ 'claude-code': 'applied' }));
    mockCheckClaudeLogin.mockResolvedValue({ loggedIn: false, source: 'none' });
    const result = await checkClaudeCodeLogin();
    expect(result.status).toBe('warn');
    expect(result.detail).toBe('not-logged-in');
  });
});

describe('runCodeCliDoctor', () => {
  it('汇总两项检查并带时间戳', async () => {
    mockGetToolSnapshots.mockResolvedValue(snapshots({ 'claude-code': 'applied' }));
    mockGetToolStates.mockResolvedValue({});
    mockCheckClaudeLogin.mockResolvedValue({ loggedIn: true, source: 'file' });
    const report = await runCodeCliDoctor();
    expect(report.checks).toHaveLength(2);
    expect(report.checks.map((item) => item.id)).toEqual([
      'managed-tools',
      'claude-login',
    ]);
    expect(typeof report.checkedAt).toBe('number');
  });
});
