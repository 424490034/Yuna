/**
 * @jest-environment node
 */
// info 无头渠道电脑控制门用例：输入/resume 一律拒绝，停止类止损动作放行

import { resolveChannelHeadlessDecision } from '../channelHeadlessGateCore';

/** 安全设置 */
const SAFETY = {
  confirmWrites: true,
  shellPermissionMode: 'rules' as const,
  toolPermissionRules: [],
};

/** 构造判定 */
function decide(action: string) {
  return resolveChannelHeadlessDecision({
    toolName: 'desktopControl',
    input: { action },
    policy: 'permissive',
    safety: SAFETY,
  });
}

describe('无头渠道 desktopControl 门', () => {
  it('输入动作在无 UI 渠道被拒绝', () => {
    for (const action of ['click', 'type', 'press', 'drag', 'scroll', 'move']) {
      const decision = decide(action);
      expect(decision.proceed).toBe(false);
      if (decision.proceed) continue;
      expect(decision.rejectionMessage).toContain('无法确认桌面输入');
    }
  });

  it('resume 需要用户确认，无 UI 时拒绝', () => {
    expect(decide('resume').proceed).toBe(false);
  });

  it('停止/取消/强制终止/状态查询放行', () => {
    for (const action of ['status', 'stop', 'cancel', 'force_stop']) {
      expect(decide(action).proceed).toBe(true);
    }
  });
});

describe('无头渠道 online computer 门', () => {
  /** 以线上 computer 工具名判定 */
  function decideComputer(action: string) {
    return resolveChannelHeadlessDecision({
      toolName: 'computer',
      input: { action },
      policy: 'permissive',
      safety: SAFETY,
    });
  }

  it('只允许只读能力探测与关闭会话', () => {
    expect(decideComputer('capabilities').proceed).toBe(true);
    expect(decideComputer('close').proceed).toBe(true);
  });

  it('方法链与脚本一律拒绝', () => {
    for (const action of ['call', 'run']) {
      expect(decideComputer(action).proceed).toBe(false);
    }
  });
});
