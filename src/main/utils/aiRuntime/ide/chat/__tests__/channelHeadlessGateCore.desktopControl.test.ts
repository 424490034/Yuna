/**
 * @jest-environment node
 */
// info 无头渠道桌面控制门用例：官方 CUA 工具无论策略与规则一律拒绝

import { resolveChannelHeadlessDecision } from '../channelHeadlessGateCore';

/** 安全设置 */
const SAFETY = {
  confirmWrites: true,
  shellPermissionMode: 'rules' as const,
  toolPermissionRules: [],
};

/** 构造判定 */
describe('无头渠道桌面控制门', () => {
  /** 以线上 CUA 工具名判定 */
  function decideCua(toolName: string, input: Record<string, unknown> = {}) {
    return resolveChannelHeadlessDecision({
      toolName,
      input,
      policy: 'permissive',
      safety: SAFETY,
    });
  }

  it('cua_run_code、cua 与 cua_flow 在宽松策略下也一律拒绝', () => {
    for (const toolName of ['cua_run_code', 'cua', 'cua_flow']) {
      const decision = decideCua(toolName, { code: 'return 1;' });
      expect(decision.proceed).toBe(false);
      if (!decision.proceed) {
        expect(decision.rejectionMessage).toContain('当前无交互界面，无法确认桌面输入');
      }
    }
  });

  it('旧 computer 工具名不再享受能力门放行（默认分支放行）', () => {
    expect(decideCua('computer', { action: 'close' }).proceed).toBe(true);
  });

  it('allow 规则不能让无头渠道执行 CUA', () => {
    const decision = resolveChannelHeadlessDecision({
      toolName: 'cua_run_code',
      input: {},
      policy: 'permissive',
      safety: {
        ...SAFETY,
        toolPermissionRules: [{ behavior: 'allow', toolName: 'cua_run_code' }],
      },
    });
    expect(decision.proceed).toBe(false);
  });
});
