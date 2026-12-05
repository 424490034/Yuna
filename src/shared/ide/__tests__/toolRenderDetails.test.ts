/** 工具结果渲染细节标记的编解码与归一化测试。 */

import {
  encodeToolRenderDetailsMarker,
  normalizeReadToolRenderDetails,
  normalizeToolRenderDetails,
  readToolRenderDetails,
  stripToolRenderDetailsMarker,
  withToolRenderDetails,
  type ToolRenderDetails,
} from '../toolRenderDetails';

/** 编辑类渲染细节样例 */
const EDIT_DETAILS: ToolRenderDetails = {
  notice: 'Preview deferred: 远程文件在编辑执行时拉取',
  checkoutNotice: 'Edited worktree: feature (session: main)',
};

describe('工具渲染细节尾注编解码', () => {
  it('编码后可完整解码（含中文）', () => {
    const marker = encodeToolRenderDetailsMarker(EDIT_DETAILS);
    expect(marker).toContain('<!--yuna-tool-details:');
    const decoded = readToolRenderDetails(`Updated a.ts${marker}`);
    expect(decoded).toEqual(EDIT_DETAILS);
  });

  it('去除尾注后保留原始文本', () => {
    const marker = encodeToolRenderDetailsMarker(EDIT_DETAILS);
    expect(stripToolRenderDetailsMarker(`Updated a.ts${marker}`)).toBe('Updated a.ts');
  });

  it('无尾注或损坏尾注返回 null', () => {
    expect(readToolRenderDetails('Updated a.ts')).toBeNull();
    expect(readToolRenderDetails('<!--yuna-tool-details:@@@@-->')).toBeNull();
  });

  it('无字段时不产生尾注', () => {
    expect(withToolRenderDetails('done', {})).toBe('done');
    expect(withToolRenderDetails('done', null)).toBe('done');
  });
});

describe('内核 details 归一化', () => {
  it('提取 edit 的 notice 与 perFileResults checkoutNotice', () => {
    const details = normalizeToolRenderDetails({
      notice: 'Preview deferred',
      perFileResults: [
        { checkoutNotice: 'Edited worktree: feature' },
        { checkoutNotice: 'Edited worktree: feature' },
      ],
    });
    expect(details).toEqual({
      notice: 'Preview deferred',
      checkoutNotice: 'Edited worktree: feature',
    });
  });

  it('提取 bash access 与改动文件（edit diff / write content）', () => {
    const details = normalizeToolRenderDetails({
      access: 'write',
      changes: [
        {
          tool: 'edit',
          mode: 'execute',
          exitCode: 0,
          args: { path: 'src/a.ts' },
          inner: {
            path: 'src/a.ts',
            firstChangedLine: 12,
            diff: '@@ -1,1 +12,2 @@\n-old\n+new\n+line',
          },
        },
        {
          tool: 'write',
          mode: 'execute',
          exitCode: 0,
          args: { path: 'src/b.ts', content: 'a\nb' },
          inner: { resolvedPath: 'src/b.ts' },
        },
      ],
    });
    expect(details?.access).toBe('write');
    expect(details?.changes).toEqual([
      {
        path: 'src/a.ts',
        additions: 2,
        deletions: 1,
        diff: '@@ -1,1 +12,2 @@\n-old\n+new\n+line',
        startLine: 12,
      },
      {
        path: 'src/b.ts',
        additions: 2,
        deletions: 0,
        newStr: 'a\nb',
        isNew: true,
      },
    ]);
  });

  it('提取 bash 执行结果 footer（合法 exitCode=0 不得丢弃）', () => {
    expect(normalizeToolRenderDetails({ exitCode: 0, durationMs: 1200 })).toEqual({
      exitCode: 0,
      durationMs: 1200,
    });
  });

  it('兼容字符串数值、嵌套 metadata 与超时字符串布尔', () => {
    expect(
      normalizeToolRenderDetails({
        meta: { exitCode: '1', durationMs: '2500' },
        timedOut: 'false',
      }),
    ).toEqual({ exitCode: 1, durationMs: 2500 });
    expect(
      normalizeToolRenderDetails({
        details: { wallTimeMs: 300, timed_out: 'true' },
      }),
    ).toEqual({ durationMs: 300, timedOut: true });
  });

  it('兼容 JSON 字符串 details 载荷', () => {
    expect(
      normalizeToolRenderDetails('{"exitCode":2,"durationMs":42,"timedOut":true}'),
    ).toEqual({ exitCode: 2, durationMs: 42, timedOut: true });
  });

  it('忽略无效数值、负耗时与假超时字段', () => {
    expect(
      normalizeToolRenderDetails({ exitCode: 'abc', durationMs: -1, timedOut: 'no' }),
    ).toBeNull();
  });

  it('无任何可渲染字段返回 null（不补造能力）', () => {
    expect(normalizeToolRenderDetails({ access: 'invalid' })).toBeNull();
    expect(normalizeToolRenderDetails({ changes: [] })).toBeNull();
  });

  it('提取 read/write/edit 结果诊断（内核消息文本格式）', () => {
    const details = normalizeToolRenderDetails({
      diagnostics: {
        server: 'typescript',
        messages: [
          'src/a.ts:3:5 [error] Type error',
          'src/a.ts:9:1 [warning] Unused variable',
        ],
        summary: '1 error(s), 1 warning(s)',
        errored: false,
      },
    });
    expect(details?.diagnostics).toEqual([
      { severity: 'error', message: 'Type error', file: 'src/a.ts', line: 3, column: 5 },
      {
        severity: 'warning',
        message: 'Unused variable',
        file: 'src/a.ts',
        line: 9,
        column: 1,
      },
    ]);
  });

  it('兼容 writethrough 的 messages 字段与结构化诊断数组', () => {
    expect(
      normalizeToolRenderDetails({ messages: ['[info] note'], errored: false })?.diagnostics,
    ).toEqual([{ severity: 'info', message: 'note' }]);
    expect(
      normalizeToolRenderDetails({
        diagnostics: [{ severity: 'hint', message: 'try this', path: 'b.ts', line: '4' }],
      })?.diagnostics,
    ).toEqual([{ severity: 'hint', message: 'try this', file: 'b.ts', line: 4 }]);
  });
});

describe('read 结果警告细节归一化', () => {
  it('透传 resolvedPath、截断统计与 notes', () => {
    const details = normalizeToolRenderDetails({
      kind: 'file',
      resolvedPath: '/repo/src/a.ts',
      truncation: {
        truncated: true,
        truncatedBy: 'lines',
        totalLines: 500,
        outputLines: 100,
        totalBytes: 4096,
        outputBytes: 2048,
      },
      meta: { truncation: { nextOffset: 101 } },
      notes: ['note one', 'note one', 'note two'],
    });
    expect(details?.read).toEqual({
      resolvedPath: '/repo/src/a.ts',
      truncated: true,
      truncatedBy: 'lines',
      totalLines: 500,
      outputLines: 100,
      totalBytes: 4096,
      outputBytes: 2048,
      nextOffset: 101,
      notes: ['note one', 'note two'],
    });
  });

  it('透传首行超限与路径纠正', () => {
    const details = normalizeToolRenderDetails({
      suffixResolution: { from: 'a.ts', to: '/repo/a.ts' },
      truncation: { truncated: true, truncatedBy: 'bytes', firstLineExceedsLimit: true },
    });
    expect(details?.read).toEqual({
      suffixResolution: { from: 'a.ts', to: '/repo/a.ts' },
      truncated: true,
      truncatedBy: 'bytes',
      firstLineExceedsLimit: true,
    });
  });

  it('read 工具缺 kind 时按 read 归一化截断统计', () => {
    expect(
      normalizeReadToolRenderDetails({
        truncation: {
          truncated: true,
          truncatedBy: 'bytes',
          totalLines: 5000,
          outputLines: 262,
          totalBytes: 57191,
          outputBytes: 49933,
        },
      })?.read,
    ).toEqual({
      truncated: true,
      truncatedBy: 'bytes',
      totalLines: 5000,
      outputLines: 262,
      totalBytes: 57191,
      outputBytes: 49933,
    });
  });

  it('read kind 的截断统计单独也能识别', () => {
    expect(
      normalizeToolRenderDetails({
        kind: 'file',
        truncation: { truncated: true, truncatedBy: 'bytes', totalBytes: 2048 },
      })?.read,
    ).toEqual({ truncated: true, truncatedBy: 'bytes', totalBytes: 2048 });
  });

  it('普通工具 details 不误判为 read', () => {
    expect(normalizeToolRenderDetails({ totalLines: 10, truncated: true })).toBeNull();
    expect(normalizeToolRenderDetails({ path: 'a.ts', content: 'x' })).toBeNull();
    // grep/find 根级 truncation 无 read kind 时不认作 read
    expect(
      normalizeToolRenderDetails({ truncation: { truncated: true, truncatedBy: 'lines' } }),
    ).toBeNull();
  });
});
