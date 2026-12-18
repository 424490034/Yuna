/**
 * 预步上下文账本桥接测试
 *
 * 覆盖插件消息 content/source 还原、新增消息识别与重复注入抑制。
 */
import type { ModelMessage } from 'ai';
import {
  buildPreStepHistory,
  collectPreStepAddedMessages,
  preStepMessageFingerprint,
  stripPreStepMessageSource,
  type PreStepPreservedMessage,
} from '../preStepLedgerCore';
import { initEntryLedger, syncLegacyTailIntoLedger } from '../sendPathWiring';
import { appendPendingSteer } from '../stepLedger';

/** 官方消息 source 样例 */
const INSTRUCTION_SOURCE = {
  kind: 'agent-instructions',
  form: 'instructions',
  baseline: true,
  baselineIdentity: { cwd: '/workspace' },
  changes: [],
};

/** 官方指令消息内容（content 为文本块数组） */
function instructionContent(text: string): Array<{ type: 'text'; text: string }> {
  return [{ type: 'text', text }];
}

/** 插件指令消息样例 */
function instructionMessage(text: string): Record<string, unknown> {
  return {
    role: 'user',
    content: instructionContent(text),
    source: INSTRUCTION_SOURCE,
  };
}

describe('预步上下文账本桥接', () => {
  it('从账本构建历史时排除待注入 steer 并还原原始 content/source', () => {
    const base = initEntryLedger([{ role: 'user', content: '你好' }], 1000);
    const withInstruction = syncLegacyTailIntoLedger(
      base,
      [
        { role: 'user', content: '你好' },
        { role: 'user', content: instructionContent('工作区指令') as unknown as string },
      ] as ModelMessage[],
      1100,
    );
    const withSteer = appendPendingSteer(withInstruction, '轮内注入', 1200);
    const preserved = new Map<string, PreStepPreservedMessage>();
    preserved.set('user\u0000工作区指令', {
      source: INSTRUCTION_SOURCE,
      content: instructionContent('工作区指令'),
    });

    const history = buildPreStepHistory(withSteer, preserved);

    expect(history).toHaveLength(2);
    expect(history[0]).toEqual({ role: 'user', content: '你好' });
    expect(history[1]).toEqual({
      role: 'user',
      content: instructionContent('工作区指令'),
      source: INSTRUCTION_SOURCE,
    });
  });

  it('插件重复注入相同指令时不计入新增并抑制账本膨胀', () => {
    let ledger = initEntryLedger([{ role: 'user', content: '你好' }], 1000);
    const preserved = new Map<string, PreStepPreservedMessage>();
    const pluginMessage = instructionMessage('工作区指令');

    // 第一步：插件首次注入指令
    const step1Input = buildPreStepHistory(ledger, preserved);
    const step1Output = [...step1Input, pluginMessage];
    const step1Added = collectPreStepAddedMessages(step1Input, step1Output, preserved);
    expect(step1Added).toEqual([pluginMessage]);
    expect(preserved.get('user\u0000工作区指令')).toEqual({
      source: INSTRUCTION_SOURCE,
      content: instructionContent('工作区指令'),
    });
    const step1Messages = step1Added.map(stripPreStepMessageSource) as ModelMessage[];
    ledger = syncLegacyTailIntoLedger(
      ledger,
      [{ role: 'user', content: '你好' }, ...step1Messages],
      1100,
    );
    expect(ledger.filter((entry) => entry.kind === 'message')).toHaveLength(2);

    // 第二步：历史中已带原始 content/source 指令，官方插件判同后不再追加
    const step2Input = buildPreStepHistory(ledger, preserved);
    expect(step2Input[1]).toEqual(pluginMessage);
    const reinserted = instructionMessage('工作区指令');
    const pluginCheckSkip = step2Input.some((message) => {
      const record = message as { content?: unknown; source?: unknown };
      return (
        JSON.stringify(record.content) === JSON.stringify(reinserted.content) &&
        JSON.stringify(record.source) === JSON.stringify(reinserted.source)
      );
    });
    expect(pluginCheckSkip).toBe(true);

    // 即使插件异常再次追加，新增判定只保留真正新增的一条，账本不再线性膨胀
    const step2Output = [...step2Input, reinserted];
    const step2Added = collectPreStepAddedMessages(step2Input, step2Output, preserved);
    expect(step2Added).toEqual([reinserted]);
    ledger = syncLegacyTailIntoLedger(ledger, step2Input as ModelMessage[], 1200);
    expect(ledger.filter((entry) => entry.kind === 'message')).toHaveLength(2);
  });

  it('剥离 source 后不污染宿主发送消息', () => {
    const stripped = stripPreStepMessageSource(instructionMessage('工作区指令'));
    expect('source' in stripped).toBe(false);
    expect(preStepMessageFingerprint(instructionMessage('工作区指令'))).toBe(
      preStepMessageFingerprint(stripped),
    );
  });
});
