/**
 * magicWorkerCapabilityCore 测试 — 原生版本门槛、执行入口缺失与探测失败回退原因
 */
import { resolveMagicWorkerCapability } from '../magicWorkerCapabilityCore';

describe('resolveMagicWorkerCapability', () => {
  it('19.1.0 且存在原生入口时使用原生 magic', () => {
    expect(
      resolveMagicWorkerCapability({ engineVersion: '19.1.0', nativeRunnerAvailable: true }),
    ).toEqual({ mode: 'native' });
  });

  it('18.20.2 低于门槛时回退并说明版本原因', () => {
    const capability = resolveMagicWorkerCapability({
      engineVersion: '18.20.2',
      nativeRunnerAvailable: true,
    });
    expect(capability.mode).toBe('local');
    if (capability.mode === 'local') {
      expect(capability.reason).toContain('18.20.2');
      expect(capability.reason).toContain('19.1.0');
    }
  });

  it('缺少原生入口时回退并说明入口原因', () => {
    const capability = resolveMagicWorkerCapability({
      engineVersion: '19.1.0',
      nativeRunnerAvailable: false,
    });
    expect(capability).toEqual({
      mode: 'local',
      reason: 'IDE worker 未提供原生 magic 执行入口，已回退本地 magic 完成器。',
    });
  });

  it('版本探测失败时优先回退并保留探测原因', () => {
    const capability = resolveMagicWorkerCapability({
      probeError: 'fork 失败',
      nativeRunnerAvailable: true,
    });
    expect(capability.mode).toBe('local');
    if (capability.mode === 'local') {
      expect(capability.reason).toContain('fork 失败');
    }
  });

  it('版本串不可解析时回退', () => {
    const capability = resolveMagicWorkerCapability({
      engineVersion: 'dev-build',
      nativeRunnerAvailable: true,
    });
    expect(capability.mode).toBe('local');
    if (capability.mode === 'local') {
      expect(capability.reason).toContain('无法解析');
    }
  });
});
