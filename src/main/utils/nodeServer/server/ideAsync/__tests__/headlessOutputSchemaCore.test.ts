/**
 * @jest-environment node
 */
// info 无头结构化输出提示核心：指令渲染、提醒阶梯、结束重置、最终文本解析

import {
  OUTPUT_SCHEMA_REMINDER_THRESHOLDS,
  buildOutputSchemaReminder,
  extractStructuredOutput,
  renderOutputSchemaInstruction,
  resetOutputSchemaReminder,
} from '../headlessOutputSchemaCore';

describe('renderOutputSchemaInstruction', () => {
  const schema = { type: 'object', properties: { answer: { type: 'string' } } };

  it('包含 schema 与结束约定（严格模式）', () => {
    const text = renderOutputSchemaInstruction(schema, 'strict');
    expect(text).toContain('<output-schema>');
    expect(text).toContain('严格模式');
    expect(text).toContain('"answer"');
    expect(text).toContain('只输出一个 JSON');
  });

  it('宽松模式改为回退说明', () => {
    expect(renderOutputSchemaInstruction(schema, 'permissive')).toContain('宽松模式');
  });

  it('循环结构不抛异常', () => {
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    expect(() => renderOutputSchemaInstruction(circular, 'strict')).not.toThrow();
  });
});

describe('buildOutputSchemaReminder 阶梯', () => {
  it('未达阈值返回 null', () => {
    expect(buildOutputSchemaReminder(0)).toBeNull();
  });

  it('按 1/3/5 次逐级增强', () => {
    const first = buildOutputSchemaReminder(OUTPUT_SCHEMA_REMINDER_THRESHOLDS[0]);
    const second = buildOutputSchemaReminder(OUTPUT_SCHEMA_REMINDER_THRESHOLDS[1]);
    const third = buildOutputSchemaReminder(OUTPUT_SCHEMA_REMINDER_THRESHOLDS[2]);
    expect(first).toContain('请确认');
    expect(second).toContain('不是有效 JSON');
    expect(third).toContain('再次提醒');
  });
});

describe('resetOutputSchemaReminder', () => {
  it('结束时重置返回 null', () => {
    expect(resetOutputSchemaReminder()).toBeNull();
  });
});

describe('extractStructuredOutput', () => {
  it('解析裸 JSON 与代码围栏 JSON', () => {
    expect(extractStructuredOutput('{"a":1}')).toEqual({ ok: true, value: { a: 1 } });
    expect(extractStructuredOutput('```json\n{"b":2}\n```')).toEqual({ ok: true, value: { b: 2 } });
  });

  it('非 JSON 与空文本返回失败', () => {
    expect(extractStructuredOutput('not json')).toEqual({ ok: false });
    expect(extractStructuredOutput('   ')).toEqual({ ok: false });
  });
});
