/**
 * @jest-environment node
 */
// info 无头 output-schema 回合决策：约束注入、最终 yield 校验、提醒阶梯与结束重置

import {
  HEADLESS_OUTPUT_SCHEMA_MAX_ATTEMPTS,
  buildHeadlessSchemaInstruction,
  decideHeadlessSchemaFinal,
  resetHeadlessSchemaTurn,
  type HeadlessSchemaPolicy,
} from '../headlessOutputSchemaTurn';

/** 目标 schema */
const schema: Record<string, unknown> = {
  type: 'object',
  properties: { answer: { type: 'string' } },
  required: ['answer'],
};

describe('buildHeadlessSchemaInstruction', () => {
  it('无 schema 返回 null（零注入）', () => {
    expect(buildHeadlessSchemaInstruction({})).toBeNull();
  });

  it('有 schema 返回含约束块的系统片段', () => {
    const text = buildHeadlessSchemaInstruction({ outputSchema: schema });
    expect(text).toContain('<output-schema>');
    expect(text).toContain('严格模式');
    expect(text).toContain('"answer"');
  });

  it('宽松模式使用回退说明', () => {
    const text = buildHeadlessSchemaInstruction({
      outputSchema: schema,
      schemaMode: 'permissive',
    });
    expect(text).toContain('宽松模式');
  });
});

describe('decideHeadlessSchemaFinal', () => {
  it('无 schema 跳过校验', () => {
    expect(decideHeadlessSchemaFinal('not json', {})).toEqual({ kind: 'skip' });
  });

  it('合规 JSON 直接接受', () => {
    expect(
      decideHeadlessSchemaFinal('{"answer":"ok"}', { outputSchema: schema }),
    ).toEqual({ kind: 'accepted' });
  });

  it('代码围栏 JSON 视为合规', () => {
    expect(
      decideHeadlessSchemaFinal('```json\n{"answer":"ok"}\n```', { outputSchema: schema }),
    ).toEqual({ kind: 'accepted' });
  });

  it('严格模式非 JSON 在阶梯内返回带提醒的重跑', () => {
    const verdict = decideHeadlessSchemaFinal('not json', {
      outputSchema: schema,
      schemaMode: 'strict',
    });
    expect(verdict).toEqual({
      kind: 'retry',
      attempt: 1,
      reminder: expect.stringContaining('请确认'),
    });
  });

  it('严格模式累计失败按阶梯推进并封顶', () => {
    const second = decideHeadlessSchemaFinal('bad', {
      outputSchema: schema,
      schemaAttempt: 2,
    });
    expect(second.kind).toBe('retry');
    if (second.kind === 'retry') {
      expect(second.attempt).toBe(3);
      expect(second.reminder).toContain('不是有效 JSON');
    }
    expect(
      decideHeadlessSchemaFinal('bad', {
        outputSchema: schema,
        schemaAttempt: HEADLESS_OUTPUT_SCHEMA_MAX_ATTEMPTS - 1,
      }),
    ).toEqual({ kind: 'exhausted' });
  });

  it('宽松模式非 JSON 接受回退文本，不重跑', () => {
    const policy: HeadlessSchemaPolicy = {
      outputSchema: schema,
      schemaMode: 'permissive',
    };
    expect(decideHeadlessSchemaFinal('plain text', policy)).toEqual({ kind: 'accepted' });
  });
});

describe('resetHeadlessSchemaTurn', () => {
  it('结束重置不抛异常', () => {
    expect(() => resetHeadlessSchemaTurn()).not.toThrow();
  });
});
