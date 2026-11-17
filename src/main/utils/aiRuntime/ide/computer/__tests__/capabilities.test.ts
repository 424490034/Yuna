/**
 * @jest-environment node
 */
// info 能力探测用例：覆盖平台不支持、权限拒绝、锁屏/安全桌面、无人值守与探测失败

import { probeDesktopCapabilities } from '../capabilities';
import type { PowerShellResult, PowerShellRunner } from '../powershell';
import type { DesktopPermissionStatus } from '../types';

/** 构造 PowerShell 结果 */
function resultOf(value: unknown): PowerShellResult {
  return {
    stdout: JSON.stringify(value),
    stderr: '',
    exitCode: 0,
    timedOut: false,
  };
}

/** 构造只回放会话探测的 runner */
function runnerOf(value: unknown): PowerShellRunner {
  return {
    run: jest.fn(async () => resultOf(value)),
  };
}

/** 构造固定权限探针 */
function probeOf(status: DesktopPermissionStatus) {
  return jest.fn(async () => status);
}

/** 活动交互式桌面的会话探测数据 */
const ACTIVE_SESSION = {
  ok: true,
  sessionId: 1,
  connectState: 0,
  desktopName: 'Default',
  desktopError: 0,
  foregroundHandle: 100,
  visibleWindowCount: 12,
};

describe('probeDesktopCapabilities', () => {
  it('非 Windows 平台明确返回 unsupported 且不启动探测', async () => {
    const runner: PowerShellRunner = { run: jest.fn() };
    const capabilities = await probeDesktopCapabilities({
      platform: 'darwin',
      runner,
      captureProbe: probeOf('granted'),
      axProbe: probeOf('granted'),
    });

    expect(runner.run).not.toHaveBeenCalled();
    expect(capabilities.backend).toBe('unsupported');
    expect(capabilities.capturePermission).toBe('unsupported');
    expect(capabilities.windowPermission).toBe('unsupported');
    expect(capabilities.axPermission).toBe('unsupported');
    expect(capabilities.hints.join('\n')).toContain('仅支持 Windows');
  });

  it('活动桌面返回四类权限并保留 always-ask 审批键', async () => {
    const capabilities = await probeDesktopCapabilities({
      platform: 'win32',
      runner: runnerOf(ACTIVE_SESSION),
      captureProbe: probeOf('granted'),
      axProbe: probeOf('granted'),
    });

    expect(capabilities.backend).toBe('windows');
    expect(capabilities.capturePermission).toBe('granted');
    expect(capabilities.windowPermission).toBe('granted');
    expect(capabilities.axPermission).toBe('granted');
    expect(capabilities.screenState.screenLocked).toBe(false);
    expect(capabilities.screenState.secureDesktop).toBe(false);
    expect(capabilities.controlPolicy.approvalKey).toBe('computer.control');
    expect(capabilities.controlPolicy.defaultDecision).toBe('always-ask');
    expect(capabilities.controlPolicy.inputActionsImplemented).toBe(false);
    expect(capabilities.controlPolicy.controlAllowed).toBe(true);
  });

  it('安全桌面或锁屏时拒绝控制并提示解锁方式', async () => {
    const capabilities = await probeDesktopCapabilities({
      platform: 'win32',
      runner: runnerOf({
        ...ACTIVE_SESSION,
        desktopName: 'Winlogon',
      }),
      captureProbe: probeOf('denied'),
      axProbe: probeOf('denied'),
    });

    expect(capabilities.screenState.screenLocked).toBe(true);
    expect(capabilities.screenState.secureDesktop).toBe(true);
    expect(capabilities.controlPolicy.controlAllowed).toBe(false);
    expect(capabilities.hints.join('\n')).toContain('解锁');
    expect(capabilities.hints.join('\n')).toContain('截图权限被拒绝');
    expect(capabilities.hints.join('\n')).toContain('可访问性读取被拒绝');
  });

  it('无人值守会话默认拒绝控制，仅允许只读探测', async () => {
    const capabilities = await probeDesktopCapabilities({
      platform: 'win32',
      runner: runnerOf({
        ...ACTIVE_SESSION,
        sessionId: 0,
        connectState: 4,
      }),
      captureProbe: probeOf('unavailable'),
      axProbe: probeOf('unavailable'),
    });

    expect(capabilities.controlPolicy.controlAllowed).toBe(false);
    expect(capabilities.controlPolicy.refusalReason).toContain('无人值守');
    expect(capabilities.hints.join('\n')).toContain('无人值守');
  });

  it('会话探测失败时不伪造权限，返回 unknown/unavailable', async () => {
    const runner: PowerShellRunner = {
      run: jest.fn(async () => {
        throw new Error('powershell 启动失败');
      }),
    };
    const capabilities = await probeDesktopCapabilities({
      platform: 'win32',
      runner,
      captureProbe: probeOf('unavailable'),
      axProbe: probeOf('unavailable'),
    });

    expect(capabilities.windowPermission).toBe('unavailable');
    expect(capabilities.screenState.screenLocked).toBeNull();
    expect(capabilities.controlPolicy.controlAllowed).toBe(false);
    expect(capabilities.hints.join('\n')).toContain('无法读取会话与锁屏状态');
  });

  it('截图权限被拒绝时仍如实保留 AX 权限结果', async () => {
    const capabilities = await probeDesktopCapabilities({
      platform: 'win32',
      runner: runnerOf(ACTIVE_SESSION),
      captureProbe: probeOf('denied'),
      axProbe: probeOf('granted'),
    });

    expect(capabilities.capturePermission).toBe('denied');
    expect(capabilities.axPermission).toBe('granted');
  });
});
