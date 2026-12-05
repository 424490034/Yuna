/**
 * @jest-environment node
 */
/**
 * 流中规则接线测试
 *
 * ideChatService 依赖过多无法在单测直接加载，按源码契约断言接线点：
 * 默认关闭解析、正文增量投喂、尾部冲刷、中断续跑与纠正提示注入。
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** ideChatService 源码（接线契约数据源） */
const chatServiceSource = readFileSync(join(__dirname, '..', 'ideChatService.ts'), 'utf8');

/** 取源码片段（缺失锚点直接失败） */
function sliceAfter(anchor: string, length: number): string {
  const index = chatServiceSource.indexOf(anchor);
  expect(index).toBeGreaterThanOrEqual(0);
  return chatServiceSource.slice(index, index + length);
}

describe('流中规则 · 接线', () => {
  it('引入规则协调器与设置解析，并按设置快照创建', () => {
    expect(chatServiceSource).toContain("from './streamRules/ttsrStreamCoordinator'");
    expect(chatServiceSource).toContain("from './streamRules/ttsrSettingsCore'");
    const block = sliceAfter('const ttsrResolution = resolveTtsrStreamRuleConfig({', 400);
    expect(block).toContain('readAgentSettingsSnapshot()');
    expect(block).toContain('createTtsrStreamCoordinator');
  });

  it('主响应正文增量投喂规则状态机', () => {
    const block = sliceAfter("case 'text-delta': {\n          // info 流中规则", 900);
    expect(block).toContain('pushTtsrText(evt.content)');
    expect(block).toContain('break streamLoop');
  });

  it('主响应与续写轮结束冲刷规则尾部', () => {
    expect(chatServiceSource).toContain("flushTtsrText();\n    // info 推测执行");
    expect(chatServiceSource).toContain('// info 流中规则：续写轮结束冲刷滞留尾部');
  });

  it('中断纠偏进入续跑循环并重置流', () => {
    expect(chatServiceSource).toContain('pendingTtsrCorrection !== null');
    const block = sliceAfter("const ttsrMode = pendingTtsrCorrection !== null;", 700);
    expect(block).toContain("continueLabel = '流中规则中断纠偏'");
    expect(chatServiceSource).toContain("ttsrCoordinator.resetStream('assistant')");
  });

  it('纠正提示在下一步请求尾部注入一次', () => {
    expect(chatServiceSource).toContain(
      'const stepTtsrNotices = ttsrPendingNotices.splice(0, ttsrPendingNotices.length);',
    );
    const block = sliceAfter('...(budgetNotice || stepTtsrNotices.length > 0', 400);
    expect(block).toContain('...stepTtsrNotices');
  });

  it('五条流链路统一投喂规则状态机并在轮末冲刷', () => {
    const pushCount = chatServiceSource.match(/pushTtsrText\(evt\.content\)/g)?.length ?? 0;
    expect(pushCount).toBeGreaterThanOrEqual(5);
    const flushCount = chatServiceSource.match(/flushTtsrText\(\)/g)?.length ?? 0;
    expect(flushCount).toBeGreaterThanOrEqual(5);
  });

  it('中断纠偏直接消费规则引擎返回的指令', () => {
    expect(chatServiceSource).toContain('decision.interruptCorrection');
    expect(chatServiceSource).not.toContain(
      'pendingTtsrCorrection = buildTtsrCorrectionInstruction',
    );
  });

  it('命中观测事件与遥测日志可追踪误触发', () => {
    expect(chatServiceSource).toContain("type: 'ttsr_rule_triggered'");
    expect(chatServiceSource).toContain("`[ide-ttsr] ${event.kind}");
  });

  it('思考与工具来源接入规则状态机', () => {
    expect(chatServiceSource).toContain('pushTtsrThinking(evt.content)');
    expect(chatServiceSource).toMatch(
      /pushTtsrToolDelta\(\s*evt\.toolCallId \?\? '',\s*evt\.delta,/,
    );
    expect(chatServiceSource).toMatch(
      /flushTtsrToolStream\(\s*evt\.toolCallId \?\? '',\s*evt\.toolName,/,
    );
  });

  it('结构匹配与判官规则接入真实回复链', () => {
    expect(chatServiceSource).toContain('astMatcher: createTtsrAstMatcher()');
    expect(chatServiceSource).toContain('judge: createTtsrJudge({');
    expect(chatServiceSource).toContain('pushTtsrToolSnapshot({');
    expect(chatServiceSource).toContain("void runTtsrJudge(extracted.resultText");
  });
});
