// info 工具安全语义纯核心单测：分类求值、路径提取、路径归一、元数据附着与 MCP 映射
import path from 'node:path';
import {
  canonicalizeToolFileKey,
  resolveCallEffect,
  resolveMcpToolEffect,
  resolveToolTouchedFiles,
  withToolSafety,
} from '../toolCallSafetyCore';

describe('resolveCallEffect', () => {
  it('缺省声明沿用名称归类，显式静态声明优先', () => {
    expect(resolveCallEffect('write_file')).toBe('write');
    expect(resolveCallEffect('read', 'write', {})).toBe('write');
    expect(resolveCallEffect('unknown_tool', 'read', {})).toBe('read');
  });

  it('函数声明按入参求值，返回非法值或抛错时按 exec 保守处理', () => {
    const dynamic = (input: unknown): 'read' | 'write' =>
      (input as { mode?: string }).mode === 'write' ? 'write' : 'read';
    expect(resolveCallEffect('custom', dynamic, { mode: 'write' })).toBe('write');
    expect(resolveCallEffect('custom', dynamic, { mode: 'read' })).toBe('read');
    expect(resolveCallEffect('read', () => 'bad' as never, {})).toBe('exec');
    expect(resolveCallEffect('read', () => {
      throw new Error('boom');
    }, {})).toBe('exec');
  });
});

describe('resolveToolTouchedFiles', () => {
  it('支持各类单文件路径字段', () => {
    expect(resolveToolTouchedFiles('read', { path: 'a.ts' })).toEqual(['a.ts']);
    expect(resolveToolTouchedFiles('write', { file_path: 'b.ts' })).toEqual(['b.ts']);
    expect(resolveToolTouchedFiles('write_file', { relPath: 'src/c.ts' })).toEqual(['src/c.ts']);
    expect(resolveToolTouchedFiles('str_replace_editor', { path: 'd.ts' })).toEqual(['d.ts']);
  });

  it('移动/复制同时提取源和目标', () => {
    expect(resolveToolTouchedFiles('move_path', { from: 'a.ts', to: 'b.ts' })).toEqual(['a.ts', 'b.ts']);
    expect(resolveToolTouchedFiles('copy_path', { from: 'a.ts', to: 'dir/b.ts' })).toEqual(['a.ts', 'dir/b.ts']);
  });

  it('补丁输入提取多文件路径并跳过无路径编辑', () => {
    const patch = [
      '*** Begin Patch',
      '*** Update File: src/a.ts',
      '@@',
      '-old',
      '+new',
      '*** Add File: src/b.ts',
      '+content',
      '*** End Patch',
    ].join('\n');
    expect(resolveToolTouchedFiles('apply_patch', { input: patch })).toEqual(['src/a.ts', 'src/b.ts']);
    expect(resolveToolTouchedFiles('edit', { input: patch })).toEqual(['src/a.ts', 'src/b.ts']);
    expect(resolveToolTouchedFiles('edit', { path: 'src/direct.ts', input: patch }))
      .toEqual(['src/direct.ts', 'src/a.ts', 'src/b.ts']);
    expect(resolveToolTouchedFiles('edit', { input: 'no header' })).toBeUndefined();
    const movePatch = [
      '*** Begin Patch',
      '*** Update File: src/from.ts',
      '*** Move to: src/to.ts',
      '@@',
      '-old',
      '+new',
      '*** End Patch',
    ].join('\n');
    expect(resolveToolTouchedFiles('apply_patch', { input: movePatch }))
      .toEqual(['src/from.ts', 'src/to.ts']);
  });

  it('搜索工具无路径时覆盖工作区根，多目标歧义时返回未知', () => {
    expect(resolveToolTouchedFiles('grep', {}, '/repo')).toEqual(['/repo']);
    expect(resolveToolTouchedFiles('glob', { path: 'src' })).toEqual(['src']);
    expect(resolveToolTouchedFiles('find', { path: 'src' })).toEqual(['src']);
    expect(resolveToolTouchedFiles('find', {}, '/repo')).toEqual(['/repo']);
    expect(resolveToolTouchedFiles('grep', { path: 'src,lib' })).toBeUndefined();
    expect(resolveToolTouchedFiles('glob', { path: 'src/**/*.ts' })).toBeUndefined();
    expect(resolveToolTouchedFiles('grep', {})).toBeUndefined();
  });

  it('未知工具与无路径调用保持未知', () => {
    expect(resolveToolTouchedFiles('run_command', { path: 'a.ts' })).toBeUndefined();
    expect(resolveToolTouchedFiles('write_file', {})).toBeUndefined();
  });
});

describe('canonicalizeToolFileKey', () => {
  it('相对路径按工作区根转绝对，绝对路径与 URL 稳定归一', () => {
    const root = path.resolve('workspace-root');
    const absolute = path.join(root, 'src', 'a.ts').replace(/\\/g, '/').toLowerCase();
    expect(canonicalizeToolFileKey('src\\a.ts', root)).toBe(absolute);
    expect(canonicalizeToolFileKey('./src/a.ts', root)).toBe(absolute);
    expect(canonicalizeToolFileKey('file:///tmp/a.ts', root)).toBe('file:///tmp/a.ts');
    expect(canonicalizeToolFileKey('', root)).toBe('');
  });

  it('剥离本地路径查询串与冲突读选择器，冲突 URI 按未知资源处理', () => {
    const root = path.resolve('workspace-root');
    const absolute = path.join(root, 'src', 'a.ts').replace(/\\/g, '/').toLowerCase();
    expect(canonicalizeToolFileKey('src/a.ts?q=field', root)).toBe(absolute);
    expect(canonicalizeToolFileKey('src/a.ts:conflicts', root)).toBe(absolute);
    expect(canonicalizeToolFileKey('conflict://1', root)).toBe('');
    expect(canonicalizeToolFileKey('src/a.ts:conflict://1', root)).toBe('');
    expect(canonicalizeToolFileKey('src/A.ts', root)).toBe(absolute);
  });
});

describe('元数据与 MCP 映射', () => {
  it('tools 元数据附着保留原字段', () => {
    const original = { description: 'x', execute: async (): Promise<string> => 'ok' };
    const wrapped = withToolSafety(original, { effect: 'read' });
    expect(wrapped.description).toBe('x');
    expect(wrapped.execute).toBe(original.execute);
    expect(wrapped.effect).toBe('read');
  });

  it('MCP 仅显式 readOnlyHint=true 视为只读', () => {
    expect(resolveMcpToolEffect({ readOnlyHint: true })).toBe('read');
    expect(resolveMcpToolEffect({ readOnlyHint: false })).toBe('exec');
    expect(resolveMcpToolEffect({})).toBe('exec');
    expect(resolveMcpToolEffect(undefined)).toBe('exec');
  });

  it('MCP 需要交互审批时即使只读也按 exec 串行', () => {
    expect(resolveMcpToolEffect({ readOnlyHint: true }, { requiresApproval: true })).toBe('exec');
    expect(resolveMcpToolEffect({ readOnlyHint: true }, { requiresApproval: false })).toBe('read');
  });
});
