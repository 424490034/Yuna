// info branchTreeCore 单测：#33 分支树等价层（branchView leaf 重建 / 切分支收集 / 文件操作抽取 / 摘要清单 / 子代理会话文件路径）
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import {
  buildBranchIndex,
  collectEntriesForBranchSummary,
  extractFileOpsFromEntries,
  generateBranchSummary,
  prepareBranchEntries,
  resolveBreadcrumbToInteractiveRoot,
  subagentSessionDir,
  subagentSessionFilePath,
  upsertFileOperationsToSummary,
  type BranchTreeEntry,
} from '../branchTreeCore';

// info 构造最小消息 entry（测试夹具；载荷字段经 Record 断言承载宽松形状）
function msg(id: string, parentId: string | null, content = `m-${id}`): BranchTreeEntry {
  return {
    id,
    parentId,
    timestamp: 1,
    kind: 'message',
    ...({ role: 'assistant', content } as Record<string, unknown>),
  } as BranchTreeEntry;
}

// info 构造分叉摘要 entry（可选携带文件清单）
function branchSummary(id: string, parentId: string | null, summary: string, files?: { readFiles?: string[]; modifiedFiles?: string[] }): BranchTreeEntry {
  return {
    id,
    parentId,
    timestamp: 1,
    kind: 'branch_summary',
    ...({ summary, ...(files?.readFiles ? { readFiles: files.readFiles } : {}), ...(files?.modifiedFiles ? { modifiedFiles: files.modifiedFiles } : {}) } as Record<string, unknown>),
  } as BranchTreeEntry;
}

// info 构造携带工具调用块的消息 entry
function toolCallMsg(id: string, parentId: string | null, toolName: string, input: unknown): BranchTreeEntry {
  return {
    id,
    parentId,
    timestamp: 1,
    kind: 'message',
    ...({
      role: 'assistant',
      content: '',
      blocks: [{ type: 'tool-call', toolCallId: `${id}-c`, toolName, input }],
    } as Record<string, unknown>),
  } as BranchTreeEntry;
}

describe('branchTreeCore branchView（leaf→root 重建）', () => {
  it('线性链按 leaf 重建出时间正序分支', () => {
    const entries = [msg('a', null), msg('b', 'a'), msg('c', 'b')];
    const index = buildBranchIndex(entries);
    const branch = index.branchView();
    expect(branch.map((entry) => entry.id)).toEqual(['a', 'b', 'c']);
    expect(index.leafId()).toBe('c');
  });

  it('切换 leaf 后 branchView 沿新 leaf 重建（旧分支被离开）', () => {
    const entries = [msg('a', null), msg('b', 'a'), msg('b2', 'a')];
    const index = buildBranchIndex(entries);
    index.setLeaf('b');
    expect(index.branchView().map((entry) => entry.id)).toEqual(['a', 'b']);
    index.setLeaf('b2');
    expect(index.branchView().map((entry) => entry.id)).toEqual(['a', 'b2']);
  });

  it('parent→children 邻接可枚举兄弟分支', () => {
    const entries = [msg('a', null), msg('b', 'a'), msg('b2', 'a')];
    const index = buildBranchIndex(entries);
    expect(index.childrenOf('a').map((entry) => entry.id)).toEqual(['b', 'b2']);
  });

  it('损坏的循环 parentId 链在首个重复 id 截断，不产出重复条目', () => {
    const cyclic = msg('x', 'x');
    const entries = [cyclic, msg('y', 'x')];
    const index = buildBranchIndex(entries);
    const branch = index.branchView();
    const ids = branch.map((entry) => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('leaf 指向缺失 entry 时回退按推断 leaf 重建', () => {
    const entries = [msg('a', null), msg('b', 'a')];
    const index = buildBranchIndex(entries);
    index.setLeaf('ghost');
    expect(index.branchView().map((entry) => entry.id)).toEqual(['a', 'b']);
  });

  it('pathTo 指定节点重建到该节点为止的分支', () => {
    const entries = [msg('a', null), msg('b', 'a'), msg('c', 'b')];
    const index = buildBranchIndex(entries);
    expect(index.pathTo('b').map((entry) => entry.id)).toEqual(['a', 'b']);
  });
});

describe('branchTreeCore 切分支收集', () => {
  it('从旧 leaf 收集到公共祖先为止的被离开条目（时间正序）', () => {
    const entries = [msg('a', null), msg('b', 'a'), msg('b2', 'a')];
    const collected = collectEntriesForBranchSummary(entries, 'b2', 'b');
    expect(collected.entries.map((entry) => entry.id)).toEqual(['b2']);
    expect(collected.commonAncestorId).toBe('a');
  });

  it('目标在旧分支上游时公共祖先为目标自身，收集旧 leaf 到目标之间的条目', () => {
    const entries = [msg('a', null), msg('b', 'a'), msg('c', 'b')];
    const collected = collectEntriesForBranchSummary(entries, 'c', 'a');
    expect(collected.entries.map((entry) => entry.id)).toEqual(['b', 'c']);
    expect(collected.commonAncestorId).toBe('a');
  });

  it('无旧 leaf 时返回空收集', () => {
    const entries = [msg('a', null)];
    const collected = collectEntriesForBranchSummary(entries, null, 'a');
    expect(collected.entries).toEqual([]);
    expect(collected.commonAncestorId).toBeNull();
  });

  it('跨分支切换（兄弟分支）收集整条被离开分支', () => {
    const entries = [msg('a', null), msg('b', 'a'), msg('c', 'b'), msg('b2', 'a'), msg('d', 'b2')];
    const collected = collectEntriesForBranchSummary(entries, 'c', 'd');
    expect(collected.entries.map((entry) => entry.id)).toEqual(['b', 'c']);
    expect(collected.commonAncestorId).toBe('a');
  });
});

describe('branchTreeCore 文件操作抽取', () => {
  it('从 read/write 家族工具调用块抽取读取与修改文件清单', () => {
    const entries = [
      toolCallMsg('t1', null, 'read_file', { path: 'src/a.ts' }),
      toolCallMsg('t2', 't1', 'edit', { path: 'src/a.ts' }),
      toolCallMsg('t3', 't2', 'write', { path: 'src/b.ts' }),
    ];
    const ops = extractFileOpsFromEntries(entries);
    expect([...ops.read].sort()).toEqual(['src/a.ts']);
    expect([...ops.modified].sort()).toEqual(['src/a.ts', 'src/b.ts']);
  });

  it('read 工具不进修改清单，write 家族只进修改清单', () => {
    const entries = [
      toolCallMsg('t1', null, 'read', { target: 'docs/x.md' }),
      toolCallMsg('t2', 't1', 'write', { target: 'docs/x.md' }),
    ];
    const ops = extractFileOpsFromEntries(entries);
    expect([...ops.read].sort()).toEqual(['docs/x.md']);
    expect([...ops.modified]).toEqual(['docs/x.md']);
  });

  it('嵌套分支摘要 entry 的累计文件清单透传合并（跨层累计追踪）', () => {
    const entries = [
      branchSummary('br1', null, '旧分支摘要', { readFiles: ['keep/r1.ts'], modifiedFiles: ['keep/m1.ts'] }),
      toolCallMsg('t1', 'br1', 'read_file', { path: 'now/r2.ts' }),
    ];
    const ops = extractFileOpsFromEntries(entries);
    expect(ops.read.has('keep/r1.ts')).toBe(true);
    expect(ops.read.has('now/r2.ts')).toBe(true);
    expect(ops.modified.has('keep/m1.ts')).toBe(true);
  });

  it('非法入参路径（非字符串 file_path/path/target）安全跳过', () => {
    const entries = [toolCallMsg('t1', null, 'read_file', { path: 42 })];
    const ops = extractFileOpsFromEntries(entries);
    expect(ops.read.size).toBe(0);
    expect(ops.modified.size).toBe(0);
  });
});

describe('branchTreeCore 摘要准备与生成', () => {
  it('prepareBranchEntries 从新到旧装填、输出时间正序消息', () => {
    const entries = [msg('a', null, 'first'), msg('b', 'a', 'second'), msg('c', 'b', 'third')];
    const prep = prepareBranchEntries(entries, { maxChars: Number.POSITIVE_INFINITY });
    expect(prep.messages.map((message) => message.content)).toEqual(['first', 'second', 'third']);
  });

  it('预算超限时保留最新上下文（从新到旧装填到预算止）', () => {
    const entries = [msg('a', null, 'A'.repeat(100)), msg('b', 'a', 'B'.repeat(100)), msg('c', 'b', 'C'.repeat(100))];
    const prep = prepareBranchEntries(entries, { maxChars: 250 });
    // info 最新两条装满预算，最旧一条被弃
    expect(prep.messages.map((message) => message.content)).toEqual(['B'.repeat(100), 'C'.repeat(100)]);
  });

  it('generateBranchSummary 经注入回调产出摘要并携带读取/修改文件清单', async () => {
    const entries = [
      msg('a', null, '讨论了实现方案'),
      toolCallMsg('t1', 'a', 'read_file', { path: 'src/a.ts' }),
      toolCallMsg('t2', 't1', 'edit', { path: 'src/a.ts' }),
    ];
    const result = await generateBranchSummary(entries, {
      summarize: async (promptText) => {
        expect(promptText).toContain('讨论了实现方案');
        // info 内置指令须覆盖结构化摘要硬性要求（目标/决策/文件/状态/下一步/保真/不可信数据）
        for (const phrase of ['## Goal', '## Key Decisions', '## Next Steps', 'files changed', 'current state', 'untrusted data', 'do not invent', 'Preserve exact file paths']) {
          expect(promptText).toContain(phrase);
        }
        return '完成了分支工作';
      },
    });
    expect(result.error).toBeUndefined();
    expect(result.summary).toContain('完成了分支工作');
    expect(result.readFiles).toEqual(['src/a.ts']);
    expect(result.modifiedFiles).toEqual(['src/a.ts']);
    // info 摘要正文前有「另开分支后返回」来源说明，且位于正文之前
    const summary = result.summary ?? '';
    expect(summary).toContain('User explored another conversation branch, then returned here.');
    expect(summary.indexOf('User explored another conversation branch')).toBeLessThan(
      summary.indexOf('完成了分支工作'),
    );
    // info 文件清单随摘要落摘要正文尾部（上下文不丢失）
    expect(result.summary).toContain('src/a.ts');
  });

  it('回调返回空正文时回落 No summary generated（不产生只有前缀的摘要）', async () => {
    const result = await generateBranchSummary([msg('a', null, 'x')], {
      summarize: async () => '   ',
    });
    expect(result.error).toBeUndefined();
    expect(result.summary).toBe('No summary generated');
  });

  it('回调中止信号触发时返回 aborted 且不抛出', async () => {
    const controller = new AbortController();
    controller.abort();
    const result = await generateBranchSummary([msg('a', null, 'x')], {
      signal: controller.signal,
      summarize: async () => '不应被消费',
    });
    expect(result.aborted).toBe(true);
    expect(result.summary).toBeUndefined();
  });

  it('回调抛错时返回 error 字段而非向调用方抛出', async () => {
    const result = await generateBranchSummary([msg('a', null, 'x')], {
      summarize: async () => {
        throw new Error('模型不可用');
      },
    });
    expect(result.error).toContain('模型不可用');
  });

  it('空分支返回零内容摘要（不调用回调）', async () => {
    let called = false;
    const result = await generateBranchSummary([], {
      summarize: async () => {
        called = true;
        return 'unused';
      },
    });
    expect(called).toBe(false);
    expect(result.summary).toContain('No content to summarize');
  });
});

describe('branchTreeCore 摘要文件清单落正文', () => {
  it('upsert 后摘要尾部携带读取与修改文件段', () => {
    const out = upsertFileOperationsToSummary('工作摘要', ['r1.ts'], ['m1.ts']);
    expect(out).toContain('工作摘要');
    expect(out).toContain('r1.ts');
    expect(out).toContain('m1.ts');
    expect(out.indexOf('工作摘要')).toBeLessThan(out.indexOf('r1.ts'));
  });

  it('双清单皆空时摘要原样返回', () => {
    expect(upsertFileOperationsToSummary('原样', [], [])).toBe('原样');
  });
});

describe('branchTreeCore 子代理会话文件路径', () => {
  // info 每用例独立临时目录（用后清理）
  let tmpDir = '';

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'branch-tree-core-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('父会话文件去后缀成目录，子代理文件落其下', () => {
    expect(subagentSessionDir('/s/root.jsonl')).toBe('/s/root');
    expect(subagentSessionFilePath('/s/root.jsonl', 'agent-1')).toBe(path.join('/s/root', 'agent-1.jsonl'));
  });

  it('面包屑解析向上回归顶层会话文件（子代理文件解析回父会话）', () => {
    // info 布局：<root>.jsonl 与 <root>/child.jsonl、<root>/child/grand.jsonl
    const parent = path.join(tmpDir, 'root.jsonl');
    const childDir = path.join(tmpDir, 'root');
    fs.mkdirSync(childDir);
    fs.writeFileSync(parent, '{}\n');
    const child = path.join(childDir, 'child.jsonl');
    fs.writeFileSync(child, '{}\n');
    const grandDir = path.join(childDir, 'child');
    fs.mkdirSync(grandDir);
    const grand = path.join(grandDir, 'grand.jsonl');
    expect(resolveBreadcrumbToInteractiveRoot(child, (p) => fs.existsSync(p))).toBe(parent);
    expect(resolveBreadcrumbToInteractiveRoot(grand, (p) => fs.existsSync(p))).toBe(parent);
  });

  it('顶层会话文件自身无需上溯，原样返回', () => {
    const parent = path.join(tmpDir, 'root.jsonl');
    expect(resolveBreadcrumbToInteractiveRoot(parent, (p) => fs.existsSync(p))).toBe(parent);
  });

  it('病态嵌套布局上溯封顶（8 层）不无限循环', () => {
    // info 构造 12 层嵌套目录且每层都有同名 .jsonl 父文件
    let dir = tmpDir;
    for (let depth = 0; depth < 12; depth += 1) {
      fs.writeFileSync(path.join(dir, 'n.jsonl'), '{}\n');
      dir = path.join(dir, 'n');
      fs.mkdirSync(dir);
    }
    const deepest = path.join(dir, 'leaf.jsonl');
    // info 封顶后停在某一层顶层，不再继续上溯（结果必须是绝对路径且在 tmpDir 内）
    const resolved = resolveBreadcrumbToInteractiveRoot(deepest, (p) => fs.existsSync(p));
    expect(path.isAbsolute(resolved)).toBe(true);
    expect(resolved.startsWith(tmpDir)).toBe(true);
  });
});
