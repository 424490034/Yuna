// info 后台工作纯逻辑单测：三档阈值、保持 working、30 分钟上限只杀 shell、交接释放与 shell 续跑

import {
  BACKGROUND_LIMIT_MS,
  backgroundLimitOutcome,
  backgroundThreshold,
  handoffDisposition,
  isHandedOff,
  ROLE_BACKGROUND_THRESHOLD_MS,
  shouldBackground,
  SUBAGENT_BACKGROUND_THRESHOLD_MS,
  turnEndState,
  type BackgroundWork,
} from './backgroundCore';

/** 一条 shell 作业 */
const shell = (id: string): BackgroundWork => ({ kind: 'shell', id });

/** 一条子代理 */
const subagent = (id: string): BackgroundWork => ({ kind: 'subagent', id });

describe('转后台阈值', () => {
  it('Main 与 Executor 为 5 秒，子代理为 60 秒', () => {
    expect(backgroundThreshold('main')).toBe(5_000);
    expect(backgroundThreshold('executor')).toBe(5_000);
    expect(backgroundThreshold('subagent')).toBe(60_000);
    expect(ROLE_BACKGROUND_THRESHOLD_MS).toBe(5_000);
    expect(SUBAGENT_BACKGROUND_THRESHOLD_MS).toBe(60_000);
  });

  it('达到阈值即转后台', () => {
    expect(shouldBackground({ elapsedMs: 4_999, role: 'executor' })).toBe(false);
    expect(shouldBackground({ elapsedMs: 5_000, role: 'executor' })).toBe(true);
    // info 子代理阈值更高，5 秒时仍在跑
    expect(shouldBackground({ elapsedMs: 5_000, role: 'subagent' })).toBe(false);
    expect(shouldBackground({ elapsedMs: 60_000, role: 'subagent' })).toBe(true);
  });
});

describe('轮次结束时的状态', () => {
  it('有后台工作时保持 working，不报 waiting', () => {
    expect(turnEndState({ work: [shell('j1')], handedOff: false })).toBe('working');
  });

  it('无后台工作时报 waiting', () => {
    expect(turnEndState({ work: [], handedOff: false })).toBe('waiting');
  });

  it('已交接给人时报 waiting（槽位已释放）', () => {
    expect(turnEndState({ work: [shell('j1')], handedOff: true })).toBe('waiting');
  });
});

describe('交接判定', () => {
  it('有提问即视为交接', () => {
    expect(isHandedOff({ hasAttention: true })).toBe(true);
  });

  it('ready / blocked / failed 视为交接', () => {
    expect(isHandedOff({ hasAttention: false, reportState: 'ready' })).toBe(true);
    expect(isHandedOff({ hasAttention: false, reportState: 'blocked' })).toBe(true);
    expect(isHandedOff({ hasAttention: false, reportState: 'failed' })).toBe(true);
  });

  it('progress / waiting 不算交接', () => {
    expect(isHandedOff({ hasAttention: false, reportState: 'progress' })).toBe(false);
    expect(isHandedOff({ hasAttention: false, reportState: 'waiting' })).toBe(false);
  });
});

describe('交接后的后台处置', () => {
  it('子代理停止，shell 作业继续（如预览服务器）', () => {
    const disposition = handoffDisposition([shell('preview'), subagent('sa-1')]);
    expect(disposition.stopSubagents).toEqual(['sa-1']);
    expect(disposition.keepShell).toEqual(['preview']);
  });
});

describe('30 分钟上限', () => {
  it('未达上限时不处置', () => {
    const outcome = backgroundLimitOutcome({ work: [shell('j1')], elapsedMs: 60_000 });
    expect(outcome.reached).toBe(false);
    expect(outcome.killShell).toEqual([]);
  });

  it('达到上限只杀 shell，子代理允许继续', () => {
    const outcome = backgroundLimitOutcome({
      work: [shell('j1'), shell('j2'), subagent('sa-1')],
      elapsedMs: BACKGROUND_LIMIT_MS,
    });
    expect(outcome.reached).toBe(true);
    expect(outcome.killShell).toEqual(['j1', 'j2']);
    expect(outcome.liveSubagents).toEqual(['sa-1']);
    expect(outcome.summary).toContain('30 minutes');
    expect(outcome.summary).toContain('Shell jobs were killed');
    expect(outcome.summary).toContain('Subagents still run');
  });

  it('无后台工作时即使超时也不处置', () => {
    const outcome = backgroundLimitOutcome({ work: [], elapsedMs: BACKGROUND_LIMIT_MS * 2 });
    expect(outcome.reached).toBe(false);
  });
});
