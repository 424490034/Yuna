// info 工具安全策略单测：按实际 action/入参区分只读与写入，未知一律保守
import { resolveContextNotesToolEffect, resolveLspToolEffect } from '../toolSafetyPolicies';

describe('resolveLspToolEffect', () => {
  it('已登记的只读 LSP action 可并行', () => {
    expect(resolveLspToolEffect({ action: 'diagnostics', file: 'a.ts' })).toBe('read');
    expect(resolveLspToolEffect({ action: 'hover', file: 'a.ts' })).toBe('read');
    expect(resolveLspToolEffect({ action: 'symbols' })).toBe('read');
  });

  it('可能改文件的 action、非法或缺失 action 均按 exec', () => {
    expect(resolveLspToolEffect({ action: 'rename', file: 'a.ts' })).toBe('exec');
    expect(resolveLspToolEffect({ action: 'rename_file' })).toBe('exec');
    expect(resolveLspToolEffect({ action: 'request' })).toBe('exec');
    expect(resolveLspToolEffect({ action: 'unknown' })).toBe('exec');
    expect(resolveLspToolEffect({})).toBe('exec');
    expect(resolveLspToolEffect(null)).toBe('exec');
  });
});

describe('resolveContextNotesToolEffect', () => {
  it('省略 text 为读取，可参与只读并行', () => {
    expect(resolveContextNotesToolEffect({})).toBe('read');
    expect(resolveContextNotesToolEffect(undefined)).toBe('exec');
  });

  it('传入字符串（含空串）为写会话状态，按 exec 串行', () => {
    expect(resolveContextNotesToolEffect({ text: 'note' })).toBe('exec');
    expect(resolveContextNotesToolEffect({ text: '' })).toBe('exec');
    expect(resolveContextNotesToolEffect({ text: 1 })).toBe('exec');
    expect(resolveContextNotesToolEffect(null)).toBe('exec');
  });
});
