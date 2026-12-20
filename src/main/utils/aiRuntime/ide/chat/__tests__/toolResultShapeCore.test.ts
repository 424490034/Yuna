// info toolResultShapeCore 单测：形态识别、豁免优先级、token 估算与节省门边界
import {
  EXEMPT_MAX_CHARS,
  MIN_SAVED_TOKENS,
  classifyToolResultShape,
  estimateToolResultTokens,
  evaluateSavingsGate,
  isStructuredToolResultShape,
  resolveToolResultShapePolicy,
} from '../toolResultShapeCore';

/** 构造最小 unified diff 文本 */
function makeDiff(): string {
  return ['diff --git a/x.ts b/x.ts', '--- a/x.ts', '+++ b/x.ts', '@@ -1,2 +1,2 @@', '-const a = 1;', '+const a = 2;'].join(
    '\n',
  );
}

/** 构造表格文本（制表符分隔，表头 + 多行数据） */
function makeTable(rowCount: number): string {
  const rows = ['name\tcount\tstatus'];
  for (let index = 0; index < rowCount; index += 1) {
    rows.push(`item${index}\t${index}\tok`);
  }
  return rows.join('\n');
}

/** 构造 base64 二进制摘要文本 */
function makeBinarySummary(): string {
  const payload = 'A'.repeat(200);
  return ['Binary file matches: assets/logo.png', payload, payload].join('\n');
}

describe('classifyToolResultShape', () => {
  it('识别 unified diff', () => {
    expect(classifyToolResultShape({ toolName: 'run_command', resultText: makeDiff() })).toBe('diff');
  });

  it('识别源码读取（行号投影 / outline 标记）', () => {
    const outline = '[outline] 12 lines, 1 folded block (typescript)';
    expect(classifyToolResultShape({ toolName: 'bash', resultText: outline })).toBe('source');
    const numbered = '  1|const a = 1;\n  2|function run() {}';
    expect(classifyToolResultShape({ toolName: 'bash', resultText: numbered })).toBe('source');
  });

  it('识别测试运行输出', () => {
    const text = ['PASS src/a.test.ts', 'Tests: 3 passed, 3 total', 'Test Suites: 1 passed, 1 total'].join('\n');
    expect(classifyToolResultShape({ toolName: 'run_command', resultText: text })).toBe('test');
  });

  it('识别子代理报告（按工具名）', () => {
    expect(classifyToolResultShape({ toolName: 'task', resultText: '完成全部步骤' })).toBe('report');
    expect(classifyToolResultShape({ toolName: 'wait', resultText: '等待结束' })).toBe('report');
    expect(classifyToolResultShape({ toolName: 'openclawApplyPatch', resultText: '补丁完成' })).toBe('report');
  });

  it('识别 JSON 对象与数组', () => {
    expect(classifyToolResultShape({ toolName: 'mcp__data', resultText: '{"a":1}' })).toBe('structured-json');
    expect(classifyToolResultShape({ toolName: 'mcp__data', resultText: '[{"a":1}]' })).toBe('structured-json');
  });

  it('识别表格输出', () => {
    expect(classifyToolResultShape({ toolName: 'list_dir', resultText: makeTable(6) })).toBe('structured-table');
  });

  it('识别二进制摘要', () => {
    expect(classifyToolResultShape({ toolName: 'run_command', resultText: makeBinarySummary() })).toBe(
      'structured-binary',
    );
  });

  it('检索输出归类为 search', () => {
    expect(classifyToolResultShape({ toolName: 'grep', resultText: 'a.ts:1:const a = 1;' })).toBe('search');
    expect(classifyToolResultShape({ toolName: 'glob', resultText: 'src/a.ts' })).toBe('search');
  });

  it('纯文本兜底', () => {
    expect(classifyToolResultShape({ toolName: 'run_command', resultText: 'hello world' })).toBe('text');
  });
});

describe('豁免优先级', () => {
  it('报告工具结果优先于内容形态', () => {
    expect(classifyToolResultShape({ toolName: 'task', resultText: makeDiff() })).toBe('report');
  });

  it('diff 优先于执行工具默认文本', () => {
    expect(classifyToolResultShape({ toolName: 'run_command', resultText: makeDiff() })).toBe('diff');
  });

  it('检索工具即使内容是 JSON 也归为 search（不进入结构化整形）', () => {
    expect(classifyToolResultShape({ toolName: 'grep', resultText: '{"a":1}' })).toBe('search');
  });

  it('检索工具输出即使形似 diff 也按 search 整读（≤12k）', () => {
    const policy = resolveToolResultShapePolicy({ toolName: 'grep', resultText: makeDiff() });
    expect(policy.kind).toBe('search');
    expect(policy.exemptEligible).toBe(true);
    expect(policy.exempt).toBe(true);
    expect(policy.reason).toBe('exempt-whole');
  });

  it('结构化判定顺序为 JSON > 二进制 > 表格', () => {
    expect(isStructuredToolResultShape('structured-json')).toBe(true);
    expect(isStructuredToolResultShape('structured-table')).toBe(true);
    expect(isStructuredToolResultShape('structured-binary')).toBe(true);
    expect(isStructuredToolResultShape('search')).toBe(false);
  });
});

describe('resolveToolResultShapePolicy', () => {
  it('结构化形态在预算内整读', () => {
    const policy = resolveToolResultShapePolicy({
      toolName: 'mcp__data',
      resultText: `{"a":"${'x'.repeat(100)}"}`,
    });
    expect(policy.kind).toBe('structured-json');
    expect(policy.exemptEligible).toBe(true);
    expect(policy.exempt).toBe(true);
    expect(policy.reason).toBe('exempt-whole');
  });

  it('结构化形态超预算不再整读', () => {
    const policy = resolveToolResultShapePolicy({
      toolName: 'mcp__data',
      resultText: `{"a":"${'x'.repeat(EXEMPT_MAX_CHARS)}"}`,
    });
    expect(policy.exemptEligible).toBe(true);
    expect(policy.exempt).toBe(false);
    expect(policy.reason).toBe('exempt-over-budget');
  });

  it('检索形态超预算不再整读', () => {
    const policy = resolveToolResultShapePolicy({
      toolName: 'grep',
      resultText: `a.ts:1:${'x'.repeat(EXEMPT_MAX_CHARS)}`,
    });
    expect(policy.exemptEligible).toBe(true);
    expect(policy.exempt).toBe(false);
    expect(policy.reason).toBe('exempt-over-budget');
  });
});

describe('estimateToolResultTokens', () => {
  it('ASCII 按 4 字符 1 token 估算', () => {
    expect(estimateToolResultTokens('a'.repeat(400))).toBe(100);
    expect(estimateToolResultTokens('')).toBe(0);
  });

  it('CJK 按 1 字符 1 token 估算', () => {
    expect(estimateToolResultTokens('中'.repeat(100))).toBe(100);
    expect(estimateToolResultTokens('中a')).toBe(2);
  });
});

describe('evaluateSavingsGate', () => {
  it('节省刚好达到阈值时通过', () => {
    const decision = evaluateSavingsGate({
      originalText: 'a'.repeat(400),
      shapedText: '',
    });
    expect(decision.applied).toBe(true);
    expect(decision.reason).toBe('saved-enough');
    expect(decision.savedTokens).toBe(MIN_SAVED_TOKENS);
  });

  it('节省低于阈值时回退', () => {
    const decision = evaluateSavingsGate({
      originalText: 'a'.repeat(396),
      shapedText: '',
    });
    expect(decision.applied).toBe(false);
    expect(decision.reason).toBe('insufficient-saving');
    expect(decision.savedTokens).toBe(99);
  });

  it('无压缩收益时回退', () => {
    const decision = evaluateSavingsGate({ originalText: 'same text', shapedText: 'same text' });
    expect(decision.applied).toBe(false);
    expect(decision.reason).toBe('no-reduction');
    expect(decision.savedChars).toBe(0);
  });

  it('CJK 节省按字符计 token', () => {
    expect(evaluateSavingsGate({ originalText: '中'.repeat(99), shapedText: '' }).applied).toBe(false);
    expect(evaluateSavingsGate({ originalText: '中'.repeat(100), shapedText: '' }).applied).toBe(true);
  });
});
