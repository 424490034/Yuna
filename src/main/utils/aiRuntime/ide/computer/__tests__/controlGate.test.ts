/**
 * @jest-environment node
 */
// info 电脑控制安全门用例：默认 always-ask、只读拒绝、无 UI 拒绝、锁屏/安全桌面/无人值守拒绝

import {
  CONTROL_APPROVAL_KEY,
  resolveControlGate,
  type ControlGateInput,
} from '../controlGate';
import type { DesktopScreenState } from '../types';

/** 活动已解锁桌面的会话状态 */
const ACTIVE_STATE: DesktopScreenState = {
  sessionId: 1,
  sessionActive: true,
  screenLocked: false,
  secureDesktop: false,
  inputDesktopName: 'Default',
  inputDesktopError: 0,
  foregroundHandle: 10,
};

/** 构造门入参 */
function inputOf(overrides: Partial<ControlGateInput> = {}): ControlGateInput {
  return {
    actionKind: 'click',
    readOnlyMode: false,
    interactiveUi: true,
    platform: 'win32',
    screenState: ACTIVE_STATE,
    ...overrides,
  };
}

describe('resolveControlGate', () => {
  it('声明独立审批键 computer.control 且默认 always-ask', () => {
    expect(CONTROL_APPROVAL_KEY).toBe('computer.control');
    const decision = resolveControlGate(inputOf());
    expect(decision.allowed).toBe(true);
    expect(decision.approvalKey).toBe('computer.control');
    expect(decision.defaultDecision).toBe('always-ask');
  });

  it('只读模式拒绝任何输入注入，并给出原因与操作提示', () => {
    const decision = resolveControlGate(inputOf({ readOnlyMode: true }));
    expect(decision.allowed).toBe(false);
    expect(decision.code).toBe('READ_ONLY');
    expect(decision.reason).toContain('只读');
    expect(decision.hint).toContain('截图');
  });

  it('只读模式下仍允许只读状态查询', () => {
    const decision = resolveControlGate(inputOf({
      actionKind: 'status',
      readOnlyMode: true,
    }));
    expect(decision.allowed).toBe(true);
  });

  it('无可交互 UI 时拒绝输入，禁止静默降级', () => {
    const decision = resolveControlGate(inputOf({ interactiveUi: false }));
    expect(decision.allowed).toBe(false);
    expect(decision.code).toBe('HEADLESS_REFUSED');
    expect(decision.reason).toContain('交互');
    expect(decision.hint).not.toBe('');
  });

  it('非 Windows 平台明确拒绝', () => {
    const decision = resolveControlGate(inputOf({ platform: 'darwin' }));
    expect(decision.allowed).toBe(true);
    const linux = resolveControlGate(inputOf({ platform: 'linux' }));
    expect(linux.allowed).toBe(false);
    expect(linux.code).toBe('UNSUPPORTED_PLATFORM');
  });

  it('锁屏时拒绝输入', () => {
    const decision = resolveControlGate(inputOf({
      screenState: { ...ACTIVE_STATE, screenLocked: true },
    }));
    expect(decision.allowed).toBe(false);
    expect(decision.code).toBe('SCREEN_LOCKED');
  });

  it('安全桌面（UAC/登录界面）时拒绝输入', () => {
    const decision = resolveControlGate(inputOf({
      screenState: { ...ACTIVE_STATE, secureDesktop: true },
    }));
    expect(decision.allowed).toBe(false);
    expect(decision.code).toBe('SECURE_DESKTOP');
  });

  it('无人值守或非交互会话时拒绝输入', () => {
    const decision = resolveControlGate(inputOf({
      screenState: { ...ACTIVE_STATE, sessionActive: false, sessionId: 0 },
    }));
    expect(decision.allowed).toBe(false);
    expect(decision.code).toBe('UNATTENDED_SESSION');
  });

  it('状态未知时按失败关闭拒绝输入', () => {
    const decision = resolveControlGate(inputOf({
      screenState: {
        sessionId: null,
        sessionActive: null,
        screenLocked: null,
        secureDesktop: null,
        inputDesktopName: null,
        inputDesktopError: null,
        foregroundHandle: null,
      },
    }));
    expect(decision.allowed).toBe(false);
    expect(decision.code).toBe('SCREEN_STATE_UNKNOWN');
  });
});
