/** subagentSchemaCore 测试：schema 归一与 strict/permissive 校验分支。 */

import {
  applySubagentOutputValidation,
  normalizeOutputSchema,
  normalizeSchemaMode,
  validateAgainstOutputSchema,
} from '../subagentSchemaCore';

/** 简单对象 schema */
const schema = {
  type: 'object',
  required: ['summary'],
  properties: {
    summary: { type: 'string' },
    score: { type: 'number' },
  },
};

describe('subagentSchemaCore', () => {
  it('归一 schema 对象与 JSON 字符串', () => {
    expect(normalizeOutputSchema(schema)).toEqual(schema);
    expect(normalizeOutputSchema(JSON.stringify(schema))).toEqual(schema);
    expect(normalizeOutputSchema('not-json')).toBeUndefined();
  });

  it('模式仅 strict 生效', () => {
    expect(normalizeSchemaMode('strict')).toBe('strict');
    expect(normalizeSchemaMode('other')).toBe('permissive');
    expect(normalizeSchemaMode(undefined)).toBe('permissive');
  });

  it('strict 校验通过时保留结果且不标记回退', () => {
    const result = applySubagentOutputValidation({
      text: '{"summary":"ok","score":1}',
      schema,
      mode: 'strict',
    });
    expect(result.schemaFallback).toBe(false);
    expect(result.structuredResult).toEqual({ summary: 'ok', score: 1 });
  });

  it('strict 校验失败时回退 permissive 并标记', () => {
    const result = applySubagentOutputValidation({
      text: '{"score":"high"}',
      schema,
      mode: 'strict',
    });
    expect(result.schemaFallback).toBe(true);
    expect(result.structuredResult).toEqual({ score: 'high' });
    expect(validateAgainstOutputSchema({ score: 'high' }, schema)).toContain('summary');
  });

  it('permissive 不校验类型，解析失败返回空结果', () => {
    const result = applySubagentOutputValidation({
      text: '{"score":"high"}',
      schema,
      mode: 'permissive',
    });
    expect(result.schemaFallback).toBe(false);
    expect(result.structuredResult).toEqual({ score: 'high' });
    expect(
      applySubagentOutputValidation({ text: '纯文本', schema, mode: 'strict' }).structuredResult,
    ).toBeUndefined();
  });
});
