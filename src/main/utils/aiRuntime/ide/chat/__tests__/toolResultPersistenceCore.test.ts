// info toolResultPersistenceCore 单测：大结果落盘的头+尾预览、阈值语义与落盘失败降级
import { promises as fsp } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import {
  PERSIST_HEAD_CHARS,
  PERSIST_TAIL_CHARS,
  buildPersistedPreviewMessage,
  persistLargeToolResultIfNeeded,
} from '../toolResultPersistenceCore';

/** 构造指定行数的检索结果文本（首尾带哨兵，便于断言头尾都进入预览） */
function makeLargeOutput(lineCount: number): string {
  const lines: string[] = [];
  for (let index = 0; index < lineCount; index += 1) {
    if (index === 0) {
      lines.push('HEAD_SENTINEL_FIRST_LINE');
    } else if (index === lineCount - 1) {
      lines.push('TAIL_SENTINEL_LAST_LINE');
    } else {
      lines.push(`line ${index} ${'x'.repeat(60)}`);
    }
  }
  return lines.join('\n');
}

/** 创建临时工作区目录 */
async function makeTempWorkspace(): Promise<string> {
  return fsp.mkdtemp(path.join(os.tmpdir(), 'yuna-persist-'));
}

describe('buildPersistedPreviewMessage', () => {
  it('超大结果预览同时保留头部与尾部（尾部告警可见）', () => {
    // 构造超过 40K 的文本（头尾各 20K 预算）
    const content = makeLargeOutput(1400);
    // 构建 preview 消息
    const message = buildPersistedPreviewMessage('grep', '.yuna/local/tool-results/t/a.txt', content.length, content);
    // 头部哨兵必须保留
    expect(message).toContain('HEAD_SENTINEL_FIRST_LINE');
    // 尾部哨兵必须保留（此前 head-only 预览会丢失尾部 limit/parse 提示）
    expect(message).toContain('TAIL_SENTINEL_LAST_LINE');
    // 中段省略标记必须出现
    expect(message).toContain('lines (');
    expect(message).toContain('chars) omitted');
    // 截断提示给出行号区间而不是无效的 offset 指引
    expect(message).toContain('kept lines 1-');
    expect(message).not.toContain('use offset');
  });
});

describe('persistLargeToolResultIfNeeded', () => {
  it('小结果原样返回且不落盘', async () => {
    // 创建临时工作区
    const workspaceRoot = await makeTempWorkspace();
    const resultText = 'short result';
    // 执行落盘判定
    const out = await persistLargeToolResultIfNeeded({
      toolName: 'grep',
      toolCallId: 'call-small',
      resultText,
      workspaceRoot,
      threadId: 'thread-test',
    });
    expect(out.persisted).toBe(false);
    expect(out.resultText).toBe(resultText);
  });

  it('超工具阈值但预览可容纳时进入节省门判定（阈值不被头尾预算吞掉）', async () => {
    // 30K 结果虽超 grep 阈值 20K，但小于头+尾 40K 预算：阈值必须生效，由节省门决定是否落盘
    const workspaceRoot = await makeTempWorkspace();
    const resultText = makeLargeOutput(500);
    const out = await persistLargeToolResultIfNeeded({
      toolName: 'grep',
      toolCallId: 'call-mid',
      resultText,
      workspaceRoot,
      threadId: 'thread-test',
    });
    expect(resultText.length).toBeLessThan(PERSIST_HEAD_CHARS + PERSIST_TAIL_CHARS);
    expect(out.persisted).toBe(false);
    expect(out.resultText).toBe(resultText);
    // info 不再落到 below-effective-threshold，而是进入节省门（无压缩收益）
    expect(out.decision.action).toBe('gate-skip');
    expect(out.decision.reason).toBe('no-reduction');
  });

  it('搜索输出在 12K 内整读，不被结构化整形', async () => {
    const workspaceRoot = await makeTempWorkspace();
    // info 形似 diff 的检索结果仍按搜索形态整读
    const resultText = ['diff --git a/x.ts b/x.ts', '--- a/x.ts', '+++ b/x.ts', '@@ -1 +1 @@']
      .concat(Array.from({ length: 200 }, (_, i) => `a.ts:${i + 1}|const a = ${i};`))
      .join('\n');
    expect(resultText.length).toBeLessThan(12_000);
    const out = await persistLargeToolResultIfNeeded({
      toolName: 'grep',
      toolCallId: 'call-search',
      resultText,
      workspaceRoot,
      threadId: 'thread-test',
    });
    expect(out.persisted).toBe(false);
    expect(out.resultText).toBe(resultText);
    expect(out.decision.shape).toBe('search');
    expect(out.decision.action).toBe('exempt-whole');
  });

  it('头尾预算内的超长单行也被截断并附行号（完整原文仍可回读）', async () => {
    const workspaceRoot = await makeTempWorkspace();
    // info 首行 5K，其余约 24K：总长未超头+尾预算，但超过 grep 阈值
    const longLine = `HEAD_LONG_${'x'.repeat(5_000)}`;
    const resultText = [longLine, ...Array.from({ length: 340 }, (_, i) => `line ${i} ${'y'.repeat(60)}`), 'TAIL_SENTINEL'].join(
      '\n',
    );
    expect(resultText.length).toBeGreaterThan(20_000);
    expect(resultText.length).toBeLessThan(PERSIST_HEAD_CHARS + PERSIST_TAIL_CHARS);
    const out = await persistLargeToolResultIfNeeded({
      toolName: 'grep',
      toolCallId: 'call-long-line',
      resultText,
      workspaceRoot,
      threadId: 'thread-test',
    });
    expect(out.persisted).toBe(true);
    expect(out.resultText).toContain('chars: line 1]');
    expect(out.resultText).not.toContain('x'.repeat(5_000));
    // 完整原文写入落盘路径
    const saved = await fsp.readFile(
      path.join(workspaceRoot, '.yuna', 'local', 'tool-results', 'thread-test', 'grep-call-long-line.txt'),
      'utf8',
    );
    expect(saved).toBe(resultText);
  });

  it('超预算结果落盘并返回头+尾预览与 local 引用', async () => {
    // 构造超过 40K 且超 grep 阈值的文本
    const workspaceRoot = await makeTempWorkspace();
    const resultText = makeLargeOutput(1400);
    // 执行落盘
    const out = await persistLargeToolResultIfNeeded({
      toolName: 'grep',
      toolCallId: 'call-large',
      resultText,
      workspaceRoot,
      threadId: 'thread-test',
    });
    expect(out.persisted).toBe(true);
    // 完整原文写入 scratch 目录
    const saved = await fsp.readFile(
      path.join(workspaceRoot, '.yuna', 'local', 'tool-results', 'thread-test', 'grep-call-large.txt'),
      'utf8',
    );
    expect(saved).toBe(resultText);
    // 预览保留头尾并附 local:// 引用
    expect(out.resultText).toContain('HEAD_SENTINEL_FIRST_LINE');
    expect(out.resultText).toContain('TAIL_SENTINEL_LAST_LINE');
    expect(out.resultText).toContain('local://tool-results/thread-test/');
  });

  it('read 结果永不落盘', async () => {
    // read 由原生分页自行收口，不二次落盘
    const workspaceRoot = await makeTempWorkspace();
    const resultText = makeLargeOutput(1400);
    const out = await persistLargeToolResultIfNeeded({
      toolName: 'read',
      toolCallId: 'call-read',
      resultText,
      workspaceRoot,
      threadId: 'thread-test',
    });
    expect(out.persisted).toBe(false);
    expect(out.resultText).toBe(resultText);
  });

  it('落盘失败降级为头+尾内存预览', async () => {
    // 用文件路径充当工作区根，令 mkdir/writeFile 失败
    const brokenRoot = path.join(await makeTempWorkspace(), 'not-a-dir');
    await fsp.writeFile(brokenRoot, 'x', 'utf8');
    // 执行落盘（预期失败降级）
    const resultText = makeLargeOutput(1400);
    const out = await persistLargeToolResultIfNeeded({
      toolName: 'grep',
      toolCallId: 'call-broken',
      resultText,
      workspaceRoot: brokenRoot,
      threadId: 'thread-test',
    });
    expect(out.persisted).toBe(false);
    // 降级预览仍保留头尾与省略提示
    expect(out.resultText).toContain('HEAD_SENTINEL_FIRST_LINE');
    expect(out.resultText).toContain('TAIL_SENTINEL_LAST_LINE');
    expect(out.resultText).toContain('middle omitted');
  });

  it('结构化结果在预算内整读（豁免）', async () => {
    const workspaceRoot = await makeTempWorkspace();
    const resultText = 'x'.repeat(10_000);
    const out = await persistLargeToolResultIfNeeded({
      toolName: 'task',
      toolCallId: 'call-report',
      resultText,
      workspaceRoot,
      threadId: 'thread-test',
    });
    expect(out.persisted).toBe(false);
    expect(out.resultText).toBe(resultText);
    // info 报告形态在 12K 预算内整读，决策给出命中原因
    expect(out.decision.action).toBe('exempt-whole');
    expect(out.decision.reason).toBe('exempt-whole');
    expect(out.decision.shape).toBe('report');
  });

  it('超预算的报告结果回落到阈值判定', async () => {
    const workspaceRoot = await makeTempWorkspace();
    const resultText = 'x'.repeat(13_000);
    const out = await persistLargeToolResultIfNeeded({
      toolName: 'task',
      toolCallId: 'call-report-over',
      resultText,
      workspaceRoot,
      threadId: 'thread-test',
    });
    expect(out.persisted).toBe(false);
    expect(out.resultText).toBe(resultText);
    expect(out.decision.action).toBe('below-threshold');
    expect(out.decision.reason).toBe('below-effective-threshold');
  });

  it('节省门在收益不足时保留原样', async () => {
    const workspaceRoot = await makeTempWorkspace();
    // 约 40.4K：刚过有效阈值，头尾预览加提示后收益不足 100 token
    const resultText = Array.from({ length: 400 }, () => 'x'.repeat(100)).join('\n');
    const out = await persistLargeToolResultIfNeeded({
      toolName: 'grep',
      toolCallId: 'call-gate',
      resultText,
      workspaceRoot,
      threadId: 'thread-test',
    });
    expect(out.persisted).toBe(false);
    expect(out.resultText).toBe(resultText);
    expect(out.decision.action).toBe('gate-skip');
    expect(out.decision.reason).toBe('insufficient-saving');
    expect(out.decision.savedTokens).toBeLessThan(out.decision.minSavedTokens);
  });

  it('结构化 JSON 超阈值按骨架保留', async () => {
    const workspaceRoot = await makeTempWorkspace();
    const data: Record<string, string> = {};
    for (let index = 0; index < 3_000; index += 1) {
      data[`key_${index}`] = 'x'.repeat(40);
    }
    const resultText = JSON.stringify(data);
    const out = await persistLargeToolResultIfNeeded({
      toolName: 'mcp__data',
      toolCallId: 'call-json',
      resultText,
      workspaceRoot,
      threadId: 'thread-test',
    });
    expect(out.persisted).toBe(true);
    expect(out.resultText).toContain('Shape: structured-json');
    expect(out.resultText).toContain('Retention: structured-json');
    expect(out.resultText).toContain('keys');
    // 完整原文仍落盘可回读
    const saved = await fsp.readFile(
      path.join(workspaceRoot, '.yuna', 'local', 'tool-results', 'thread-test', 'mcp__data-call-json.txt'),
      'utf8',
    );
    expect(saved).toBe(resultText);
  });

  it('表格超阈值按表头与头尾样本保留', async () => {
    const workspaceRoot = await makeTempWorkspace();
    const rows = ['id\tname\tstatus'];
    for (let index = 0; index < 4_000; index += 1) {
      rows.push(`${index}\titem-${index}\tok`);
    }
    const resultText = rows.join('\n');
    const out = await persistLargeToolResultIfNeeded({
      toolName: 'list_dir',
      toolCallId: 'call-table',
      resultText,
      workspaceRoot,
      threadId: 'thread-test',
    });
    expect(out.persisted).toBe(true);
    expect(out.resultText).toContain('Shape: structured-table');
    expect(out.resultText).toContain('Retention: structured-table');
    expect(out.resultText).toContain('rows omitted');
  });

  it('二进制大结果按摘要占位保留', async () => {
    const workspaceRoot = await makeTempWorkspace();
    const resultText = `Binary file matches: assets/logo.png\n${'A'.repeat(200_000)}`;
    const out = await persistLargeToolResultIfNeeded({
      toolName: 'mcp__blob',
      toolCallId: 'call-binary',
      resultText,
      workspaceRoot,
      threadId: 'thread-test',
    });
    expect(out.persisted).toBe(true);
    expect(out.resultText).toContain('Shape: structured-binary');
    expect(out.resultText).toContain('binary data omitted');
    expect(out.resultText.length).toBeLessThan(5_000);
  });

  it('超大结果预览有界且不整串切分', async () => {
    const workspaceRoot = await makeTempWorkspace();
    const resultText = Array.from({ length: 20_000 }, () => 'x'.repeat(100)).join('\n');
    const out = await persistLargeToolResultIfNeeded({
      toolName: 'grep',
      toolCallId: 'call-huge',
      resultText,
      workspaceRoot,
      threadId: 'thread-test',
    });
    expect(out.persisted).toBe(true);
    expect(out.resultText.length).toBeLessThan(50_000);
    expect(out.decision.savedTokens).toBeGreaterThan(0);
  });
});

describe('长行策略', () => {
  it('超长单行截断到保留长度并附行号', () => {
    const content = `${'x'.repeat(1_000)}\n${makeLargeOutput(1_400)}`;
    const message = buildPersistedPreviewMessage('grep', '.yuna/local/tool-results/t/a.txt', content.length, content);
    expect(message).toContain('chars: line 1]');
    expect(message).not.toContain('x'.repeat(1_000));
  });
});
