/**
 * @jest-environment node
 */
// info ttsrManager 单测：条件规则运行时匹配（注册/快照替换/增量缓冲/scope 域/重复门控/判定候选）
import { createTtsrManager, asBucketTtsrManager, type TtsrMatchContext, type TtsrSettingsInput } from '../ttsrManager';
import type { Rule } from '../../../prompt/ruleTypes';
import { bucketRules, createNoopTtsrManager } from '../../../prompt/ruleBuckets';

/** 构造测试规则（缺省无任何分流字段） */
function makeRule(overrides: Partial<Rule> & { name: string }): Rule {
  return {
    path: `rules/${overrides.name}.md`,
    content: `${overrides.name} 正文`,
    _source: { provider: 'project', path: `rules/${overrides.name}.md` },
    ...overrides,
  };
}

/** 文本流上下文 */
const textCtx: TtsrMatchContext = { source: 'text' };
/** 工具流上下文（edit 工具命中 *.ts 路径） */
const editCtx: TtsrMatchContext = { source: 'tool', toolName: 'edit', filePaths: ['src/a.ts'] };

describe('ttsrManager 注册面', () => {
  it('enabled=false 时 addRule 恒拒绝（退化到静态桶）', () => {
    const manager = createTtsrManager({ enabled: false });
    expect(manager.addRule(makeRule({ name: 'c', condition: ['error'] }))).toBe(false);
    expect(manager.hasRules()).toBe(false);
  });

  it('无任何条件字段的规则拒绝注册', () => {
    const manager = createTtsrManager();
    expect(manager.addRule(makeRule({ name: 'plain' }))).toBe(false);
  });

  it('condition/astCondition/question 命中即注册并进入运行时匹配', () => {
    const manager = createTtsrManager();
    expect(manager.addRule(makeRule({ name: 'c', condition: ['error'] }))).toBe(true);
    expect(manager.addRule(makeRule({ name: 'a', astCondition: ['fn($$$)'] }))).toBe(true);
    expect(manager.addRule(makeRule({ name: 'q', question: '是否越权？' }))).toBe(true);
    expect(manager.hasRules()).toBe(true);
  });

  it('同名规则重复注册拒绝（先注册者优先）', () => {
    const manager = createTtsrManager();
    expect(manager.addRule(makeRule({ name: 'c', condition: ['a'] }))).toBe(true);
    expect(manager.addRule(makeRule({ name: 'c', condition: ['b'] }))).toBe(false);
  });

  it('非法正则条件跳过该条件不抛出；全条件非法时拒绝注册', () => {
    const manager = createTtsrManager();
    // info [ 非法但可兜住；有效条件在则注册成功
    expect(manager.addRule(makeRule({ name: 'mixed', condition: ['[', 'ok'] }))).toBe(true);
    expect(manager.addRule(makeRule({ name: 'bad', condition: ['['] }))).toBe(false);
  });

  it('scope 全部 token 不可达（无 text/thinking/tool 域）时拒绝注册', () => {
    const manager = createTtsrManager();
    expect(manager.addRule(makeRule({ name: 'void-scope', condition: ['x'], scope: ['nonexistent-token!!'] }))).toBe(
      false,
    );
  });
});

describe('ttsrManager 流匹配', () => {
  it('checkDelta 增量拼接命中条件规则（跨 delta 的模式）', () => {
    const manager = createTtsrManager();
    manager.addRule(makeRule({ name: 'err', condition: ['critical error'] }));
    expect(manager.checkDelta('critical ', textCtx)).toEqual([]);
    const hits = manager.checkDelta('error', textCtx, { final: true });
    expect(hits.map((r) => r.name)).toEqual(['err']);
  });

  it('命中后 markInjected + repeatMode=once 不再重复触发', () => {
    const manager = createTtsrManager();
    manager.addRule(makeRule({ name: 'err', condition: ['boom'] }));
    manager.checkDelta('boom', textCtx, { final: true });
    manager.markInjectedByNames(['err']);
    expect(manager.checkDelta('boom', textCtx, { final: true })).toEqual([]);
  });

  it('repeatGap 轮距：after-gap 模式距上次注入不足 gap 轮不触发', () => {
    const manager = createTtsrManager({ enabled: true, repeatMode: 'after-gap', repeatGap: 3 });
    manager.addRule(makeRule({ name: 'err', condition: ['boom'], repeatMode: 'after-gap' }));
    manager.checkDelta('boom', textCtx, { final: true });
    manager.markInjectedByNames(['err']);
    manager.incrementMessageCount();
    manager.incrementMessageCount();
    expect(manager.checkDelta('boom', textCtx, { final: true })).toEqual([]);
    manager.incrementMessageCount();
    expect(manager.checkDelta('boom', textCtx, { final: true }).map((r) => r.name)).toEqual(['err']);
  });

  it('scope=text 规则不匹配 thinking 流；tool:edit(*.ts) 匹配对应工具与路径', () => {
    const manager = createTtsrManager();
    manager.addRule(makeRule({ name: 'text-only', condition: ['x'], scope: ['text'] }));
    manager.addRule(makeRule({ name: 'edit-ts', condition: ['x'], scope: ['tool:edit(*.ts)'] }));
    const thinkingCtx: TtsrMatchContext = { source: 'thinking' };
    expect(manager.checkDelta('x', thinkingCtx, { final: true }).map((r) => r.name)).toEqual([]);
    expect(manager.checkDelta('x', editCtx, { final: true }).map((r) => r.name)).toEqual(['edit-ts']);
  });

  it('resetBuffer 清空流缓冲（跨轮不串流）', () => {
    const manager = createTtsrManager();
    manager.addRule(makeRule({ name: 'err', condition: ['critical error'] }));
    manager.checkDelta('critical ', textCtx);
    manager.resetBuffer();
    // info 缓冲清空后前半模式丢失，不再命中
    expect(manager.checkDelta('error', textCtx, { final: true })).toEqual([]);
  });

  it('checkSnapshot 以快照替换缓冲（matcherDigest 形态）', () => {
    const manager = createTtsrManager();
    manager.addRule(makeRule({ name: 'err', condition: ['full snapshot'] }));
    expect(manager.checkSnapshot('full ', editCtx, { final: false })).toEqual([]);
    expect(manager.checkSnapshot('full snapshot', editCtx, { final: true }).map((r) => r.name)).toEqual(['err']);
  });
});

describe('ttsrManager 判定式规则（question）', () => {
  it('judgedCandidates 返回范围内 question 候选；claim 领取后不重复', async () => {
    const manager = createTtsrManager();
    manager.addRule(makeRule({ name: 'q1', question: '是否越权？' }));
    manager.addRule(makeRule({ name: 'plain-rule', description: 'x' }));
    const candidates = await manager.judgedCandidates('模型输出', textCtx);
    expect(candidates.map((c) => c.rule.name)).toEqual(['q1']);
    const claimed = manager.claim(candidates.map((c) => c.rule));
    expect(claimed.map((r) => r.name)).toEqual(['q1']);
    // info 已 claim 的规则本轮不再候选（重复门控生效）
    const second = await manager.judgedCandidates('模型输出', textCtx);
    expect(second).toEqual([]);
  });

  it('question 规则带 condition 时先过廉价预过滤再入候选', async () => {
    const manager = createTtsrManager();
    manager.addRule(makeRule({ name: 'q-gated', question: 'Q?', condition: ['secret'] }));
    const miss = await manager.judgedCandidates('普通输出', textCtx);
    expect(miss).toEqual([]);
    const hit = await manager.judgedCandidates('包含 secret 的输出', textCtx);
    expect(hit.map((c) => c.rule.name)).toEqual(['q-gated']);
  });
});

describe('ttsrManager replaceRules 快照替换', () => {
  it('整份替换返回已注册名单；旧注册不在新快照则注入状态清除', () => {
    const manager = createTtsrManager();
    manager.addRule(makeRule({ name: 'old', condition: ['x'] }));
    manager.markInjectedByNames(['old']);
    expect(manager.getInjectedRuleNames()).toEqual(['old']);
    const accepted = manager.replaceRules([
      makeRule({ name: 'old', condition: ['x'] }),
      makeRule({ name: 'new', condition: ['y'] }),
      makeRule({ name: 'plain', description: 'p' }),
    ]);
    expect(accepted.has('old')).toBe(true);
    expect(accepted.has('new')).toBe(true);
    expect(accepted.has('plain')).toBe(false);
    expect(manager.getRules().map((r) => r.name)).toEqual(['old', 'new']);
    // info 仍在注册名单内的注入状态保留
    expect(manager.getInjectedRuleNames()).toEqual(['old']);
  });

  it('快照替换后重置流缓冲', () => {
    const manager = createTtsrManager();
    manager.addRule(makeRule({ name: 'err', condition: ['critical error'] }));
    manager.checkDelta('critical ', textCtx);
    manager.replaceRules([makeRule({ name: 'err', condition: ['critical error'] })]);
    expect(manager.checkDelta('error', textCtx, { final: true })).toEqual([]);
  });
});

describe('ttsrManager 全局路径 globs 门', () => {
  it('规则 globs 不命中上下文路径时不出匹配', () => {
    const manager = createTtsrManager();
    manager.addRule(makeRule({ name: 'rs-only', condition: ['x'], globs: ['*.rs'] }));
    expect(manager.checkDelta('x', editCtx, { final: true })).toEqual([]);
    const rustCtx: TtsrMatchContext = { source: 'tool', toolName: 'edit', filePaths: ['src/b.rs'] };
    expect(manager.checkDelta('x', rustCtx, { final: true }).map((r) => r.name)).toEqual(['rs-only']);
  });
});

describe('ttsrManager 设置源', () => {
  it('函数设置源每次读取（活设置变更即时生效）', () => {
    const settings: TtsrSettingsInput & { enabled: boolean } = { enabled: true };
    const manager = createTtsrManager(() => settings);
    expect(manager.addRule(makeRule({ name: 'c', condition: ['x'] }))).toBe(true);
    settings.enabled = false;
    expect(manager.hasRules()).toBe(false);
    expect(manager.checkDelta('x', textCtx, { final: true })).toEqual([]);
  });

  it('clearStream 仅清理单条工具流缓冲', () => {
    const manager = createTtsrManager();
    manager.addRule(makeRule({ name: 'err', condition: ['critical error'] }));
    manager.checkDelta('critical ', { source: 'tool', toolName: 'edit', streamKey: 'call-1' });
    manager.checkDelta('critical ', { source: 'tool', toolName: 'edit', streamKey: 'call-2' });
    manager.clearStream('call-1');
    expect(
      manager.checkDelta('error', { source: 'tool', toolName: 'edit', streamKey: 'call-1' }, { final: true }),
    ).toEqual([]);
    expect(
      manager.checkDelta('error', { source: 'tool', toolName: 'edit', streamKey: 'call-2' }, { final: true }).map(
        (r) => r.name,
      ),
    ).toEqual(['err']);
  });
});

describe('ttsrManager × ruleBuckets 分桶集成', () => {
  it('真管理器下 condition 规则注册成功即移出 always/rulebook 静态桶', () => {
    const manager = createTtsrManager();
    const out = bucketRules(
      [
        makeRule({ name: 'cond-always', alwaysApply: true, condition: ['error'] }),
        makeRule({ name: 'cond-book', description: 'D', condition: ['error'] }),
        makeRule({ name: 'plain', description: 'P' }),
      ],
      asBucketTtsrManager(manager),
      { replaceTtsrRules: true },
    );
    // info 条件规则走独立匹配通道（不再静态注入）；无条件规则照常分桶
    expect(out.alwaysApplyRules.map((r) => r.name)).toEqual([]);
    expect(out.rulebookRules.map((r) => r.name)).toEqual(['plain']);
    expect(manager.getRules().map((r) => r.name)).toEqual(['cond-always', 'cond-book']);
  });

  it('TTSR 关闭（noop 形态）时 condition 规则按原序落入静态桶（分桶行为与 #5 等价不变）', () => {
    const out = bucketRules(
      [
        makeRule({ name: 'cond-always', alwaysApply: true, condition: ['error'] }),
        makeRule({ name: 'cond-book', description: 'D', condition: ['error'] }),
      ],
      createNoopTtsrManager(),
      {},
    );
    expect(out.alwaysApplyRules.map((r) => r.name)).toEqual(['cond-always']);
    expect(out.rulebookRules.map((r) => r.name)).toEqual(['cond-book']);
  });
});
