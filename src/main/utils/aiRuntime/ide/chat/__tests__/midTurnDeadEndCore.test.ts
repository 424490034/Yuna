/**
 * midTurnDeadEndCore 测试 — 轮内裁剪死路处置决策。
 *
 * 覆盖：未死路直接用、强制降级成功改用降级结果、降级仍死路则终止本轮。
 */
import {
  MID_TURN_DEAD_END_CODE,
  MidTurnDeadEndError,
  isMidTurnDeadEndError,
  isMidTurnDeadEndStreamError,
  resolveMidTurnDeadEndAction,
} from '../midTurnDeadEndCore';

describe('midTurnDeadEndCore 轮内死路处置', () => {
  it('未死路时直接采用轮内裁剪结果', () => {
    expect(
      resolveMidTurnDeadEndAction({ deadEnd: false, forcedAvailable: false, forcedDeadEnd: false }),
    ).toBe('use-trimmed');
  });

  it('强制降级可用且未死路时改用降级结果', () => {
    expect(
      resolveMidTurnDeadEndAction({ deadEnd: true, forcedAvailable: true, forcedDeadEnd: false }),
    ).toBe('use-forced');
  });

  it('强制降级仍死路时进入死路停驻（不中止本轮）', () => {
    expect(
      resolveMidTurnDeadEndAction({ deadEnd: true, forcedAvailable: true, forcedDeadEnd: true }),
    ).toBe('dead-end-parked');
  });

  it('强制降级不可用时进入死路停驻', () => {
    expect(
      resolveMidTurnDeadEndAction({ deadEnd: true, forcedAvailable: false, forcedDeadEnd: false }),
    ).toBe('dead-end-parked');
  });

  it('未死路但强制降级可用时仍以轮内裁剪为准', () => {
    expect(
      resolveMidTurnDeadEndAction({ deadEnd: false, forcedAvailable: true, forcedDeadEnd: false }),
    ).toBe('use-trimmed');
  });

  it('未死路但强制降级死路时仍以轮内裁剪为准', () => {
    expect(
      resolveMidTurnDeadEndAction({ deadEnd: false, forcedAvailable: true, forcedDeadEnd: true }),
    ).toBe('use-trimmed');
  });
});

describe('midTurnDeadEndCore 死路错误', () => {
  it('错误实例携带固定错误码且可被识别', () => {
    const error = new MidTurnDeadEndError();
    expect(error.code).toBe(MID_TURN_DEAD_END_CODE);
    expect(error.message).toContain('轮内压缩');
    expect(isMidTurnDeadEndError(error)).toBe(true);
  });

  it('错误码相同的外部错误也可被识别', () => {
    expect(isMidTurnDeadEndError({ code: MID_TURN_DEAD_END_CODE })).toBe(true);
  });

  it('普通错误与空值不被误判', () => {
    expect(isMidTurnDeadEndError(new Error('other'))).toBe(false);
    expect(isMidTurnDeadEndError(null)).toBe(false);
    expect(isMidTurnDeadEndError(undefined)).toBe(false);
  });

  it('流错误事件按原始错误/错误码/消息三种形态识别', () => {
    expect(isMidTurnDeadEndStreamError({ error: new MidTurnDeadEndError() })).toBe(true);
    expect(isMidTurnDeadEndStreamError({ code: MID_TURN_DEAD_END_CODE })).toBe(true);
    expect(isMidTurnDeadEndStreamError({ message: `wrapped ${MID_TURN_DEAD_END_CODE}` })).toBe(true);
    expect(isMidTurnDeadEndStreamError({ message: 'other' })).toBe(false);
  });
});
