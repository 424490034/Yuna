// src/main/utils/aiRuntime/ide/__tests__/agentSnapshotCore.test.ts
import { applyUnifiedDiff } from '../chat/agentSnapshotCore';

describe('agentSnapshotCore applyUnifiedDiff', () => {
  it('LF 基线：正常应用修改并保持 LF 行尾', () => {
    const previous = 'line1\nline2\nline3';
    // info 修改第二行
    const diff = ['@@ -1,3 +1,3 @@', ' line1', '-line2', '+line2-changed', ' line3'].join('\n');
    const result = applyUnifiedDiff(previous, diff);
    expect(result.ok).toBe(true);
    expect(result.content).toBe('line1\nline2-changed\nline3');
  });

  it('CRLF 基线：LF 域 diff 正常应用且写回还原 CRLF', () => {
    const previous = 'line1\r\nline2\r\nline3';
    const diff = ['@@ -1,3 +1,3 @@', ' line1', '-line2', '+line2-changed', ' line3'].join('\n');
    const result = applyUnifiedDiff(previous, diff);
    expect(result.ok).toBe(true);
    expect(result.content).toBe('line1\r\nline2-changed\r\nline3');
  });

  it('CRLF chunk 入口归一：CRLF diff 应用到 CRLF 基线结果正确', () => {
    const previous = 'alpha\r\nbeta\r\ngamma';
    // info 模型常产出 CRLF diff（Windows 环境），入口应归一后应用
    const diff = ['@@ -1,3 +1,3 @@', ' alpha', '-beta', '+beta-2', ' gamma'].join('\r\n');
    const result = applyUnifiedDiff(previous, diff);
    expect(result.ok).toBe(true);
    expect(result.content).toBe('alpha\r\nbeta-2\r\ngamma');
  });

  it('混合行尾基线：含任一 CRLF 即整文件按 CRLF 还原（近似处理）', () => {
    const previous = 'head\r\nmixed\nline3';
    const diff = ['@@ -1,3 +1,3 @@', ' head', '-mixed', '+mixed-2', ' line3'].join('\n');
    const result = applyUnifiedDiff(previous, diff);
    expect(result.ok).toBe(true);
    expect(result.content).toBe('head\r\nmixed-2\r\nline3');
  });

  it('新建文件（previous null）：从空行集应用 diff', () => {
    const diff = ['@@ -0,0 +1,2 @@', '+new1', '+new2'].join('\n');
    const result = applyUnifiedDiff(null, diff);
    expect(result.ok).toBe(true);
    expect(result.content).toBe('new1\nnew2');
  });

  it('CRLF 基线尾部空段伪影：尾部空上下文行不参与校验', () => {
    const previous = 'only\r\nlines\r\n';
    // info diff 尾部换行 split 出尾部空段，应被移除而非按空上下文行校验
    const diff = '@@ -1,3 +1,3 @@\r\n only\r\n lines\r\n';
    const result = applyUnifiedDiff(previous, diff);
    expect(result.ok).toBe(true);
    expect(result.content).toBe('only\r\nlines\r\n');
  });

  it('上下文不匹配：返回 context-mismatch 带期望/实际片段', () => {
    const previous = 'actual-content';
    const diff = ['@@ -1,1 +1,1 @@', ' expected-content'].join('\n');
    const result = applyUnifiedDiff(previous, diff);
    expect(result.ok).toBe(false);
    expect(result.error).toContain('context-mismatch');
    expect(result.error).toContain('expected-content');
    expect(result.error).toContain('actual-content');
  });

  it('删除行不匹配：返回 delete-mismatch', () => {
    const previous = 'kept\nwrong-old';
    const diff = ['@@ -1,2 +1,2 @@', ' kept', '-old-line', '+new-line'].join('\n');
    const result = applyUnifiedDiff(previous, diff);
    expect(result.ok).toBe(false);
    expect(result.error).toContain('delete-mismatch');
  });

  it('hunk 重叠：返回 hunk-overlap 防错位应用', () => {
    const previous = 'a\nb\nc';
    const diff = [
      '@@ -3,1 +3,1 @@',
      '-c',
      '+c2',
      '@@ -1,1 +1,1 @@',
      '-a',
      '+a2',
    ].join('\n');
    const result = applyUnifiedDiff(previous, diff);
    expect(result.ok).toBe(false);
    expect(result.error).toBe('hunk-overlap');
  });
});
