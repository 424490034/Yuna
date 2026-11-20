// info DG4 修复处理器单测：托管二进制重装与系统技能导入的成功/失败路径

const mockInstallTool = jest.fn();
jest.mock('../../../../binary/BinaryManager', () => ({
  BinaryManager: {
    installTool: (...args: unknown[]) => mockInstallTool(...args),
  },
}));

const mockImportSystem = jest.fn();
jest.mock('../../../../aiRuntime/skills/SkillService', () => ({
  SkillService: {
    importSystem: (...args: unknown[]) => mockImportSystem(...args),
  },
}));

import { managedToolsCheck } from '../runtimeTools';
import { skillHealthCheck } from '../runtimeSkills';

/** 修复上下文桩 */
function makeCtx(target?: string) {
  return {
    signal: new AbortController().signal,
    share: async <T>(_key: string, factory: (signal: AbortSignal) => Promise<T>) =>
      factory(new AbortController().signal),
    ...(target !== undefined ? { target } : {}),
  };
}

describe('runtime-managed-tools:reinstall', () => {
  it('缺少目标时失败', async () => {
    await expect(managedToolsCheck.fixes.reinstall(makeCtx())).resolves.toMatchObject({
      status: 'failed',
    });
  });

  it('安装成功返回 fixed', async () => {
    mockInstallTool.mockResolvedValue({ ok: true });
    await expect(managedToolsCheck.fixes.reinstall(makeCtx('claude-code'))).resolves.toEqual({
      status: 'fixed',
    });
    expect(mockInstallTool).toHaveBeenCalledWith('claude-code');
  });

  it('安装失败返回 failed 且提示旧安装槽保留且不可回滚', async () => {
    mockInstallTool.mockResolvedValue({ ok: false, message: '下载失败' });
    const outcome = await managedToolsCheck.fixes.reinstall(makeCtx('claude-code'));
    expect(outcome).toMatchObject({ status: 'failed' });
    if (outcome.status === 'failed') {
      expect(outcome.message).toContain('旧安装槽');
      expect(outcome.message).toContain('不可回滚');
    }
  });
});

describe('runtime-skills-health:import-system-skill', () => {
  it('缺少目标时失败', async () => {
    await expect(skillHealthCheck.fixes['import-system-skill'](makeCtx())).resolves.toMatchObject({
      status: 'failed',
    });
  });

  it('导入成功返回 fixed', async () => {
    mockImportSystem.mockResolvedValue({});
    await expect(
      skillHealthCheck.fixes['import-system-skill'](makeCtx('/skills/demo')),
    ).resolves.toEqual({ status: 'fixed' });
    expect(mockImportSystem).toHaveBeenCalledWith({ directoryPath: '/skills/demo' });
  });

  it('导入异常返回 failed 并带原因', async () => {
    mockImportSystem.mockRejectedValue(new Error('目录不可读'));
    const outcome = await skillHealthCheck.fixes['import-system-skill'](makeCtx('/skills/demo'));
    expect(outcome).toMatchObject({ status: 'failed' });
    if (outcome.status === 'failed') {
      expect(outcome.message).toContain('目录不可读');
    }
  });
});
