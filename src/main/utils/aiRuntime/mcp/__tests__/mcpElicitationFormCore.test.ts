/**
 * @jest-environment node
 */
// info elicitation 表单 schema 拍平与提交值校验的纯核心测试

import {
  flattenElicitSchema,
  validateElicitContent,
} from '../mcpElicitationFormCore';
import type { McpElicitRequest } from '../dataPlane/types';

// info 构造一份覆盖多种字段类型的表单请求
function formRequest(): McpElicitRequest {
  return {
    message: '请填写资料',
    requestedSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', title: '姓名', minLength: 2 },
        age: { type: 'integer', minimum: 0, maximum: 120 },
        email: { type: 'string', format: 'email' },
        color: { type: 'string', enum: ['red', 'blue'] },
        plan: { type: 'string', oneOf: [{ const: 'free', title: '免费' }, { const: 'pro' }] },
        tags: { type: 'array', items: { enum: ['a', 'b'] }, maxItems: 2 },
        consent: { type: 'boolean' },
      },
      required: ['name', 'consent'],
    },
  };
}

describe('flattenElicitSchema', () => {
  it('按属性拍平字段并标记必填与选项', () => {
    const fields = flattenElicitSchema(formRequest());
    const byKey = new Map(fields.map((field) => [field.key, field]));
    expect(fields).toHaveLength(7);
    expect(byKey.get('name')?.required).toBe(true);
    expect(byKey.get('name')?.title).toBe('姓名');
    expect(byKey.get('color')?.options?.map((option) => option.value)).toEqual(['red', 'blue']);
    expect(byKey.get('plan')?.options?.map((option) => option.label)).toEqual(['免费', 'pro']);
    expect(byKey.get('consent')?.required).toBe(true);
  });
});

describe('validateElicitContent', () => {
  it('合法提交返回规整后的内容', () => {
    const result = validateElicitContent(formRequest(), {
      name: 'yuna',
      age: 18,
      color: 'red',
      plan: 'pro',
      tags: ['a'],
      consent: true,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.content.name).toBe('yuna');
      expect(result.content.age).toBe(18);
    }
  });

  it('缺失必填字段返回字段错误', () => {
    const result = validateElicitContent(formRequest(), { age: 18 });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.map((item) => item.field)).toEqual(expect.arrayContaining(['name', 'consent']));
    }
  });

  it('字符串长度、枚举与数值区间非法时给出错误', () => {
    const result = validateElicitContent(formRequest(), {
      name: 'y',
      age: 200,
      color: 'green',
      consent: true,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      const fields = result.errors.map((item) => item.field);
      expect(fields).toEqual(expect.arrayContaining(['name', 'age', 'color']));
    }
  });

  it('邮箱格式与数组元素选项校验生效', () => {
    const result = validateElicitContent(formRequest(), {
      name: 'yuna',
      email: 'not-an-email',
      tags: ['a', 'c'],
      consent: true,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      const fields = result.errors.map((item) => item.field);
      expect(fields).toEqual(expect.arrayContaining(['email', 'tags']));
    }
  });

  it('可选字段缺省不报错，空内容对象按必填校验', () => {
    expect(validateElicitContent(formRequest(), {}).ok).toBe(false);
  });
});
