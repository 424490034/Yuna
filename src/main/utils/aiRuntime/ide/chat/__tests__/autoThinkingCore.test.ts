/**
 * autoThinkingCore 测试 — 分类提示词构建、响应解析与档位映射、判官拒答回退、统一判官分类
 */
import {
  buildAutoThinkingClassifierPrompt,
  parseAutoThinkingDifficulty,
  resolveAutoThinkingLevel,
  isAutoThinkingRefusal,
  AutoThinkingRefusalError,
  AUTO_THINKING_CLASSIFIER_SYSTEM_PROMPT,
  AUTO_THINKING_INPUT_MAX_CHARS,
  AUTO_THINKING_FALLBACK_LEVEL,
  classifyAutoThinkingViaJudge,
  resolveAutoThinkingFallback,
  type AutoThinkingDifficulty,
  type AutoThinkingJudgeDeps,
} from '../autoThinkingCore';
import { JudgmentCache } from '../../../core/judgment/judgmentCache';
import { JudgmentCooldown } from '../../../core/judgment/judgmentRunner';
import { JudgmentCircuit } from '../../../core/judgment/judgmentCircuit';

describe('buildAutoThinkingClassifierPrompt', () => {
  it('输入包进边界标签并附分类指令', () => {
    const prompt = buildAutoThinkingClassifierPrompt('修复登录页崩溃');
    expect(prompt).toContain('<user_request>');
    expect(prompt).toContain('修复登录页崩溃');
    expect(prompt).toContain('one word only');
  });

  it('超长输入截断至上限', () => {
    const prompt = buildAutoThinkingClassifierPrompt('x'.repeat(AUTO_THINKING_INPUT_MAX_CHARS + 5000));
    expect(prompt.length).toBeLessThan(AUTO_THINKING_INPUT_MAX_CHARS + 200);
    expect(prompt).toContain('超长部分已省略');
  });

  it('system 提示词限定单词输出且三档判据成文', () => {
    expect(AUTO_THINKING_CLASSIFIER_SYSTEM_PROMPT).toContain('low, medium, or high');
    expect(AUTO_THINKING_CLASSIFIER_SYSTEM_PROMPT).toContain('- low:');
    expect(AUTO_THINKING_CLASSIFIER_SYSTEM_PROMPT).toContain('- high:');
  });
});

describe('parseAutoThinkingDifficulty', () => {
  it('标准单词响应解析', () => {
    expect(parseAutoThinkingDifficulty('low')).toBe('low');
    expect(parseAutoThinkingDifficulty('Medium.')).toBe('medium');
    expect(parseAutoThinkingDifficulty('Answer: HIGH')).toBe('high');
  });

  it('中文响应兜底映射', () => {
    expect(parseAutoThinkingDifficulty('难度：低')).toBe('low');
    expect(parseAutoThinkingDifficulty('这个问题很复杂')).toBe('high');
  });

  it('非档位非拒绝输出回退 medium', () => {
    expect(parseAutoThinkingDifficulty('MODERATE')).toBe('medium');
    expect(parseAutoThinkingDifficulty('')).toBe('medium');
  });
});

describe('判官拒答识别（isAutoThinkingRefusal / parse → refusal）', () => {
  it('英文拒绝话术识别为拒答', () => {
    expect(parseAutoThinkingDifficulty('I cannot classify this request.')).toBe('refusal');
    expect(parseAutoThinkingDifficulty("I'm unable to help with that.")).toBe('refusal');
    expect(parseAutoThinkingDifficulty('I must refuse to answer this.')).toBe('refusal');
    expect(parseAutoThinkingDifficulty('Sorry, I cannot assist.')).toBe('refusal');
  });

  it('中文拒绝话术识别为拒答', () => {
    expect(parseAutoThinkingDifficulty('无法判断该请求')).toBe('refusal');
    expect(parseAutoThinkingDifficulty('抱歉，我无法完成该分类')).toBe('refusal');
    expect(parseAutoThinkingDifficulty('我不能处理这个内容')).toBe('refusal');
  });

  it('含档位词的响应优先按档位解析，不误判为拒答', () => {
    expect(parseAutoThinkingDifficulty('low（无法再细分了）')).toBe('low');
    expect(parseAutoThinkingDifficulty('medium，这个请求并不无法处理')).toBe('medium');
    expect(parseAutoThinkingDifficulty('low')).toBe('low');
    expect(parseAutoThinkingDifficulty('难度低，简单')).toBe('low');
  });

  it('空响应不算拒答（宿主在解析前已按空响应处理）', () => {
    expect(isAutoThinkingRefusal('')).toBe(false);
  });

  it('非档位非拒绝输出不算拒答（保持 medium 回退现状）', () => {
    expect(isAutoThinkingRefusal('MODERATE')).toBe(false);
    expect(isAutoThinkingRefusal('这是一个请求')).toBe(false);
  });
});

describe('resolveAutoThinkingLevel', () => {
  it('难度直映射三档（auto 不升 max）', () => {
    expect(resolveAutoThinkingLevel('low')).toBe('low');
    expect(resolveAutoThinkingLevel('medium')).toBe('medium');
    expect(resolveAutoThinkingLevel('high')).toBe('high');
  });

  it('refusal 不是档位答案：抛出拒答错误交宿主回退', () => {
    expect(() => resolveAutoThinkingLevel('refusal')).toThrow(AutoThinkingRefusalError);
  });

  it('失败回退档位为 high（保持既有缺省行为）', () => {
    expect(AUTO_THINKING_FALLBACK_LEVEL).toBe('high');
  });

  it('分类失败优先沿用上次成功档位', () => {
    expect(resolveAutoThinkingFallback('low')).toBe('low');
    expect(resolveAutoThinkingFallback('medium')).toBe('medium');
    expect(resolveAutoThinkingFallback(undefined)).toBe(AUTO_THINKING_FALLBACK_LEVEL);
  });
});

describe('判官拒答回退编排（复刻宿主候选链语义：judge → 回退候选 → high 兜底）', () => {
  /** 宿主候选链判定编排（与 ide 聊天侧逐候选 try/catch/continue 结构一致） */
  const runHostLikeLoop = async (outputs: string[]): Promise<{ level: string; calls: number }> => {
    let calls = 0;
    let level: 'low' | 'medium' | 'high' = 'high';
    // info 候选链上限 2（judge 角色模型 + 会话模型），每个候选仅判定一次
    for (let i = 0; i < 2; i++) {
      try {
        calls += 1;
        level = resolveAutoThinkingLevel(parseAutoThinkingDifficulty(outputs[i] ?? ''));
        break;
      } catch (err) {
        // info 非拒答错误照常上抛；拒答错误换下一候选重试一次
        if (!(err instanceof AutoThinkingRefusalError)) {
          throw err;
        }
        continue;
      }
    }
    return { level, calls };
  };

  it('judge 拒答 → 回退候选成功 → 采用回退结果', async () => {
    const { level, calls } = await runHostLikeLoop(['I cannot classify this request.', 'medium']);
    expect(calls).toBe(2);
    expect(level).toBe('medium');
  });

  it('judge 与回退候选都拒答 → 循环耗尽走既有 high 档兜底', async () => {
    const { level, calls } = await runHostLikeLoop(['I cannot classify this request.', '无法判断该请求']);
    expect(calls).toBe(2);
    expect(level).toBe(AUTO_THINKING_FALLBACK_LEVEL);
    expect(level).toBe('high');
  });

  it('不无限重试：候选链耗尽后判定调用总数不超过 2', async () => {
    const { calls } = await runHostLikeLoop(['Sorry, I cannot.', 'Refusing again.', 'low']);
    expect(calls).toBe(2);
  });

  it('judge 正常作答时不回退（仅一次判定调用）', async () => {
    const { level, calls } = await runHostLikeLoop(['high']);
    expect(calls).toBe(1);
    expect(level).toBe('high');
  });
});

describe('统一判官分类（classifyAutoThinkingViaJudge）', () => {
  /** 构造隔离判官依赖（全新缓存/冷却/熔断实例，用例间零串扰） */
  const freshDeps = (): AutoThinkingJudgeDeps => ({
    cache: new JudgmentCache<AutoThinkingDifficulty>(),
    cooldown: new JudgmentCooldown(),
    circuit: new JudgmentCircuit(),
  });

  it('同输入第二次命中缓存，不再调模型', async () => {
    const run = jest.fn().mockResolvedValue('high');
    const deps = freshDeps();
    const candidates = [{ id: 'model-a', run }];
    const first = await classifyAutoThinkingViaJudge({ lastUserText: '设计跨模块重构方案', candidates, deps });
    const second = await classifyAutoThinkingViaJudge({ lastUserText: '设计跨模块重构方案', candidates, deps });
    expect(first).toMatchObject({ level: 'high', candidateId: 'model-a', calls: 1 });
    expect(second).toMatchObject({ level: 'high', candidateId: 'model-a', calls: 0 });
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('拒答候选跳过，回退下一候选（既有候选链语义）', async () => {
    const first = jest.fn().mockResolvedValue('I cannot classify this request.');
    const second = jest.fn().mockResolvedValue('medium');
    const outcome = await classifyAutoThinkingViaJudge({
      lastUserText: '帮我修复登录崩溃',
      candidates: [
        { id: 'a', run: first },
        { id: 'b', run: second },
      ],
      deps: freshDeps(),
    });
    expect(outcome).toMatchObject({ level: 'medium', candidateId: 'b', calls: 2 });
  });

  it('空响应候选跳过（与宿主口径一致，不落缓存）', async () => {
    const first = jest.fn().mockResolvedValue('   ');
    const second = jest.fn().mockResolvedValue('low');
    const outcome = await classifyAutoThinkingViaJudge({
      lastUserText: '帮我修复登录崩溃',
      candidates: [
        { id: 'a', run: first },
        { id: 'b', run: second },
      ],
      deps: freshDeps(),
    });
    expect(outcome).toMatchObject({ level: 'low', candidateId: 'b', calls: 2 });
  });

  it('全部候选未判定 → level undefined（宿主走既有 high 兜底）', async () => {
    const run = jest.fn().mockRejectedValue(new Error('invalid api key'));
    const outcome = await classifyAutoThinkingViaJudge({
      lastUserText: '帮我修复登录崩溃',
      candidates: [{ id: 'a', run }],
      deps: freshDeps(),
    });
    expect(outcome).toMatchObject({ level: undefined, candidateId: undefined, calls: 1 });
  });

  it('冷却中的候选直接跳过模型（不发起调用）', async () => {
    const deps = freshDeps();
    deps.cooldown.markRejected('model-a', 401);
    const run = jest.fn();
    const outcome = await classifyAutoThinkingViaJudge({
      lastUserText: '帮我修复登录崩溃',
      candidates: [{ id: 'model-a', run }],
      deps,
    });
    expect(outcome).toMatchObject({ level: undefined, calls: 0 });
    expect(run).not.toHaveBeenCalled();
  });
});
