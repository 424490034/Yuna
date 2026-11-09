/**
 * turnRouteCore 单测 — 显式/自动升级/审查命令路由
 */

import { isComplexRequest, resolveTurnRoute } from '../turnRouteCore';

describe('resolveTurnRoute', () => {
  it('显式 team 模式恒走团队', () => {
    expect(
      resolveTurnRoute({ requestedMode: 'team', autoUpgradeEnabled: false, changedLines: 0, changedFiles: 0, requestText: '' }),
    ).toEqual({ route: 'team', reason: 'explicit-team' });
  });

  it('/review 命令优先走仅审查', () => {
    expect(
      resolveTurnRoute({
        requestedMode: 'team',
        autoUpgradeEnabled: true,
        changedLines: 1_000,
        changedFiles: 20,
        requestText: '/review',
        reviewCommand: true,
      }),
    ).toEqual({ route: 'review-only', reason: 'review-command' });
  });

  it('自动升级关闭时回落普通代理', () => {
    expect(
      resolveTurnRoute({ requestedMode: 'agent', autoUpgradeEnabled: false, changedLines: 9_000, changedFiles: 50, requestText: '' }),
    ).toEqual({ route: 'agent', reason: 'auto-upgrade-disabled' });
  });

  it('大 diff 达阈值自动升级', () => {
    expect(
      resolveTurnRoute({ requestedMode: 'agent', autoUpgradeEnabled: true, changedLines: 500, changedFiles: 6, requestText: '改一下' }),
    ).toEqual({ route: 'team', reason: 'diff-threshold' });
  });

  it('复杂请求在变更量达半阈值时升级', () => {
    const text = '先重构认证模块，再并行改造权限校验与审计日志，最后统一验证';
    expect(isComplexRequest(text)).toBe(true);
    expect(
      resolveTurnRoute({ requestedMode: 'agent', autoUpgradeEnabled: true, changedLines: 250, changedFiles: 2, requestText: text.repeat(10) }),
    ).toEqual({ route: 'team', reason: 'complex-request' });
  });

  it('低于阈值保持普通代理', () => {
    expect(
      resolveTurnRoute({ requestedMode: 'agent', autoUpgradeEnabled: true, changedLines: 20, changedFiles: 1, requestText: '改个文案' }),
    ).toEqual({ route: 'agent', reason: 'below-threshold' });
  });

  it('plan/ask/debug 不作为团队路由', () => {
    for (const mode of ['plan', 'ask', 'debug']) {
      expect(
        resolveTurnRoute({ requestedMode: mode, autoUpgradeEnabled: false, changedLines: 0, changedFiles: 0, requestText: '' }).route,
      ).toBe('agent');
      expect(
        resolveTurnRoute({ requestedMode: mode, autoUpgradeEnabled: true, changedLines: 9_000, changedFiles: 50, requestText: '' }),
      ).toEqual({ route: 'agent', reason: 'explicit-mode' });
    }
  });
});
