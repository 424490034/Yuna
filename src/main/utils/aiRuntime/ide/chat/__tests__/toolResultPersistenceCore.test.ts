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

  it('预览预算内结果不落盘（避免无收益写盘）', async () => {
    // 30K 结果虽超 grep 旧阈值 20K，但小于头+尾 40K 预算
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
});
