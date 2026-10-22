/**
 * 稳定前缀单测
 *
 * 锁定两条口径：同一输入产出逐字节相同的前缀字节序列；
 * 工具集变化（名称集合 / schema / 描述）时指纹变化，可据此判定前缀失效。
 */
import { Buffer } from 'buffer';
import {
  buildToolSetFingerprint,
  computeStablePrefix,
  isSameStablePrefix,
} from '../stablePrefix';

/** 工具入参 schema（对象） */
const SCHEMA_OBJECT = {
  type: 'object',
  properties: { path: { type: 'string' } },
  required: ['path'],
};

/** 同一 schema 的另一种键序 */
const SCHEMA_OBJECT_REORDERED = {
  required: ['path'],
  properties: { path: { type: 'string' } },
  type: 'object',
};

/** 构造工具定义 */
function makeTool(name: string, description: string, schema: unknown = SCHEMA_OBJECT): Record<string, unknown> {
  return { name, description, inputSchema: schema };
}

describe('computeStablePrefix · 字节冻结', () => {
  it('相同输入产出逐字节相同的字节序列', () => {
    const tools = [makeTool('read_file', '读取文件'), makeTool('write_file', '写入文件')];
    const first = computeStablePrefix({ system: '系统提示', tools, toolsRevision: 'r1' });
    const second = computeStablePrefix({ system: '系统提示', tools, toolsRevision: 'r1' });

    expect(second.bytes).toBe(first.bytes);
    expect(second.byteLength).toBe(first.byteLength);
    expect(second.fingerprint).toBe(first.fingerprint);
    expect(isSameStablePrefix(first, second)).toBe(true);
  });

  it('字节长度按 UTF-8 计算', () => {
    const prefix = computeStablePrefix({ system: '你是助手' });

    expect(prefix.byteLength).toBe(Buffer.byteLength('你是助手', 'utf8'));
    expect(prefix.byteLength).toBe(12);
  });

  it('system 正文排在工具序列化之前', () => {
    const prefix = computeStablePrefix({
      system: '系统提示',
      tools: [makeTool('read_file', '读取文件')],
    });

    expect(prefix.bytes.startsWith('系统提示')).toBe(true);
    expect(prefix.bytes).toContain('read_file');
  });

  it('无工具时字节序列即 system 正文', () => {
    const prefix = computeStablePrefix({ system: '系统提示' });

    expect(prefix.bytes).toBe('系统提示');
    expect(prefix.toolsRevision).toBe('');
  });
});

describe('computeStablePrefix · 工具集稳定性', () => {
  it('工具顺序变化不影响字节序列', () => {
    const first = computeStablePrefix({
      system: '系统提示',
      tools: [makeTool('read_file', '读取文件'), makeTool('write_file', '写入文件')],
    });
    const second = computeStablePrefix({
      system: '系统提示',
      tools: [makeTool('write_file', '写入文件'), makeTool('read_file', '读取文件')],
    });

    expect(second.bytes).toBe(first.bytes);
    expect(isSameStablePrefix(first, second)).toBe(true);
  });

  it('schema 键序变化不影响字节序列', () => {
    const first = computeStablePrefix({
      system: '系统提示',
      tools: [makeTool('read_file', '读取文件', SCHEMA_OBJECT)],
    });
    const second = computeStablePrefix({
      system: '系统提示',
      tools: [makeTool('read_file', '读取文件', SCHEMA_OBJECT_REORDERED)],
    });

    expect(second.bytes).toBe(first.bytes);
    expect(isSameStablePrefix(first, second)).toBe(true);
  });

  it('parameters 字段与 inputSchema 字段等价', () => {
    const first = computeStablePrefix({
      system: '系统提示',
      tools: [makeTool('read_file', '读取文件', SCHEMA_OBJECT)],
    });
    const second = computeStablePrefix({
      system: '系统提示',
      tools: [{ name: 'read_file', description: '读取文件', parameters: SCHEMA_OBJECT }],
    });

    expect(second.bytes).toBe(first.bytes);
    expect(isSameStablePrefix(first, second)).toBe(true);
  });

  it('工具新增时指纹变化且可判定前缀失效', () => {
    const first = computeStablePrefix({
      system: '系统提示',
      tools: [makeTool('read_file', '读取文件')],
      toolsRevision: 'r1',
    });
    const second = computeStablePrefix({
      system: '系统提示',
      tools: [makeTool('read_file', '读取文件'), makeTool('write_file', '写入文件')],
      toolsRevision: 'r2',
    });

    expect(second.fingerprint).not.toBe(first.fingerprint);
    expect(isSameStablePrefix(first, second)).toBe(false);
  });

  it('工具删除时指纹变化且可判定前缀失效', () => {
    const first = computeStablePrefix({
      system: '系统提示',
      tools: [makeTool('read_file', '读取文件'), makeTool('write_file', '写入文件')],
    });
    const second = computeStablePrefix({
      system: '系统提示',
      tools: [makeTool('read_file', '读取文件')],
    });

    expect(second.fingerprint).not.toBe(first.fingerprint);
    expect(isSameStablePrefix(first, second)).toBe(false);
  });

  it('工具描述变化时指纹变化', () => {
    const first = computeStablePrefix({
      system: '系统提示',
      tools: [makeTool('read_file', '读取文件')],
    });
    const second = computeStablePrefix({
      system: '系统提示',
      tools: [makeTool('read_file', '写入文件')],
    });

    expect(second.fingerprint).not.toBe(first.fingerprint);
    expect(isSameStablePrefix(first, second)).toBe(false);
  });

  it('schema 变化时指纹变化', () => {
    const first = computeStablePrefix({
      system: '系统提示',
      tools: [makeTool('read_file', '读取文件', SCHEMA_OBJECT)],
    });
    const second = computeStablePrefix({
      system: '系统提示',
      tools: [makeTool('read_file', '读取文件', { type: 'object', properties: {} })],
    });

    expect(second.fingerprint).not.toBe(first.fingerprint);
    expect(isSameStablePrefix(first, second)).toBe(false);
  });

  it('system 正文变化时指纹变化', () => {
    const first = computeStablePrefix({ system: '系统提示' });
    const second = computeStablePrefix({ system: '系统提示二' });

    expect(second.fingerprint).not.toBe(first.fingerprint);
    expect(isSameStablePrefix(first, second)).toBe(false);
  });

  it('工具集修订号变化时指纹变化（变化即失效）', () => {
    const first = computeStablePrefix({
      system: '系统提示',
      tools: [makeTool('read_file', '读取文件')],
      toolsRevision: 'r1',
    });
    const second = computeStablePrefix({
      system: '系统提示',
      tools: [makeTool('read_file', '读取文件')],
      toolsRevision: 'r2',
    });

    expect(second.toolsRevision).toBe('r2');
    expect(second.fingerprint).not.toBe(first.fingerprint);
    expect(isSameStablePrefix(first, second)).toBe(false);
  });
});

describe('buildToolSetFingerprint', () => {
  it('与工具顺序无关', () => {
    const first = buildToolSetFingerprint([
      makeTool('read_file', '读取文件'),
      makeTool('write_file', '写入文件'),
    ]);
    const second = buildToolSetFingerprint([
      makeTool('write_file', '写入文件'),
      makeTool('read_file', '读取文件'),
    ]);

    expect(second).toBe(first);
  });

  it('工具集合变化时指纹变化', () => {
    const first = buildToolSetFingerprint([makeTool('read_file', '读取文件')]);
    const second = buildToolSetFingerprint([
      makeTool('read_file', '读取文件'),
      makeTool('write_file', '写入文件'),
    ]);

    expect(second).not.toBe(first);
  });

  it('空工具集指纹稳定', () => {
    expect(buildToolSetFingerprint([])).toBe(buildToolSetFingerprint([]));
  });
});
