/**
 * resolveActionCore 测试 — 入参解析 / 执行器分流 / 无 pending 时的 apply 报错与 discard 空成功。
 */
import {
  buildNoPendingApplyError,
  buildNothingToRejectText,
  parseResolveInvocation,
  runPendingResolution,
  type ResolveInvocation,
} from '../resolveActionCore';

describe('resolveActionCore', () => {
  describe('parseResolveInvocation', () => {
    it('接受 apply 并归一化 reason', () => {
      expect(
        parseResolveInvocation({ action: 'apply', reason: '  looks good  ' }),
      ).toEqual({ action: 'apply', reason: 'looks good' });
    });

    it('接受 discard', () => {
      expect(
        parseResolveInvocation({ action: 'discard', reason: 'not needed' }),
      ).toEqual({ action: 'discard', reason: 'not needed' });
    });

    // info 覆盖各类非法入参
    const invalidInputs: unknown[] = [
      null,
      undefined,
      'apply',
      42,
      {},
      { action: 'commit', reason: 'x' },
      { action: 'apply' },
      { action: 'apply', reason: 1 },
      { action: 'apply', reason: '' },
      { action: 'apply', reason: '   ' },
    ];

    for (const input of invalidInputs) {
      it(`拒绝非法入参 ${JSON.stringify(input)}`, () => {
        expect(parseResolveInvocation(input)).toBeUndefined();
      });
    }
  });

  describe('runPendingResolution', () => {
    it('有 invoker 时转交并返回结果', async () => {
      const invoker = jest.fn(
        async (input: ResolveInvocation) => ({ applied: input.action }),
      );

      const result = await runPendingResolution('  ok  ', 'apply', { invoker });

      expect(invoker).toHaveBeenCalledTimes(1);
      expect(invoker).toHaveBeenCalledWith({ action: 'apply', reason: 'ok' });
      expect(result).toEqual({ ok: true, result: { applied: 'apply' } });
    });

    it('invoker 可同步返回', async () => {
      const result = await runPendingResolution('done', 'discard', {
        invoker: () => 'discarded',
      });
      expect(result).toEqual({ ok: true, result: 'discarded' });
    });

    it('无 invoker 时 apply 返回错误', async () => {
      const result = await runPendingResolution(' too risky ', 'apply', {});

      expect(result.ok).toBe(false);
      if (result.ok) {
        throw new Error('expected apply without pending to fail');
      }
      expect(result.error).toContain('No pending preview to apply');
      expect(result.error).toContain('too risky');
    });

    it('无 invoker 时 apply 错误附加 proposeHint', async () => {
      const result = await runPendingResolution('later', 'apply', {
        proposeHint: ' To submit the plan, use `propose` instead.',
      });

      expect(result.ok).toBe(false);
      if (result.ok) {
        throw new Error('expected apply without pending to fail');
      }
      expect(result.error).toContain('No pending preview to apply (reason: "later").');
      expect(result.error).toContain('`propose`');
    });

    it('无 invoker 时 discard 空成功', async () => {
      const result = await runPendingResolution('nothing here', 'discard', {});

      expect(result.ok).toBe(true);
      if (!result.ok) {
        throw new Error('expected discard without pending to succeed');
      }
      const text = (result.result as { text: string }).text;
      expect(text).toContain('No pending preview to reject');
      expect(text).toContain('nothing here');
      expect(text).toContain('nothing was changed');
    });

    it('无 invoker 时 discard 空成功附加 proposeHint', async () => {
      const result = await runPendingResolution('why', 'discard', {
        proposeHint: ' Try `propose` next.',
      });

      expect(result.ok).toBe(true);
      if (!result.ok) {
        throw new Error('expected discard without pending to succeed');
      }
      const text = (result.result as { text: string }).text;
      expect(text).toContain('No pending preview to reject (reason: "why")');
      expect(text).toContain('Try `propose` next.');
    });
  });

  describe('文案构造', () => {
    it('buildNoPendingApplyError 归一化提示前导空格', () => {
      const text = buildNoPendingApplyError('x', 'Use propose.');
      expect(text).toBe('No pending preview to apply (reason: "x"). Use propose.');
    });

    it('buildNothingToRejectText 无提示时保持原文', () => {
      const text = buildNothingToRejectText('x');
      expect(text).toBe(
        'No pending preview to reject (reason: "x"); nothing was changed.',
      );
    });
  });
});
