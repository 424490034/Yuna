/**
 * @jest-environment node
 */
// info acpElicitationCore 单测：字段/必填去重、保留“其他”输入、文案去重、超时提交当前值、无变更不改配置

import {
  buildElicitationInitialValues,
  buildElicitationResponse,
  dedupeElicitationMessage,
  hasElicitationChanges,
  normalizeAcpElicitation,
  type AcpElicitationForm,
} from '../acpElicitationCore';

/** 构造最小 form 请求 */
function formRequest(properties: Record<string, unknown>, required?: string[], message = ''): Parameters<typeof normalizeAcpElicitation>[0] {
  return {
    mode: 'form',
    message,
    requestedSchema: { type: 'object', properties, required },
  };
}

describe('normalizeAcpElicitation 表单投影', () => {
  it('字段名与必填项去重，保留“其他”自由输入字段', () => {
    const result = normalizeAcpElicitation(
      formRequest(
        {
          target: { type: 'string', title: '部署目标', enum: ['staging', 'prod'] },
          target__other: { type: 'string', title: '其他目标' },
          replicas: { type: 'integer', title: '副本数', default: 2 },
        },
        ['target', 'target', 'missing'],
      ),
    );
    expect(result.form?.fields.map((field) => field.name)).toEqual(['target', 'target__other', 'replicas']);
    expect(result.form?.required).toEqual(['target']);
    expect(result.form?.fields[1]?.other).toBe(true);
    expect(result.form?.fields[0]?.options).toEqual([
      { value: 'staging', title: 'staging' },
      { value: 'prod', title: 'prod' },
    ]);
  });

  it('剔除非法字段而不是拒绝整张表单', () => {
    const result = normalizeAcpElicitation(
      formRequest({
        ok: { type: 'boolean', title: '确认' },
        bad: { type: 'object' },
      }),
    );
    expect(result.form?.fields.map((field) => field.name)).toEqual(['ok']);
    expect(result.errors).toContain('字段 bad 类型不受支持');
  });

  it('无表单字段时转为文本回退并保留完整文案', () => {
    const result = normalizeAcpElicitation(formRequest({}, [], '需要在浏览器完成授权'));
    expect(result.fallback).toBe(true);
    expect(result.form?.message).toBe('需要在浏览器完成授权');
    expect(result.form?.fields.map((field) => field.name)).toEqual(['response']);
    expect(result.errors).toContain('表单没有可渲染字段');
  });

  it('非 form 模式保留文案与地址，转为可编辑文本回退', () => {
    const result = normalizeAcpElicitation({
      mode: 'url',
      message: '打开链接',
      url: 'https://auth.example/start',
      requestedSchema: undefined,
    });
    expect(result.fallback).toBe(true);
    expect(result.form?.message).toBe('打开链接\n\n链接：https://auth.example/start');
    expect(result.form?.fields[0]).toMatchObject({ name: 'response', type: 'string' });
  });

  it('非 form 且无文案/地址时取消（无可保留内容）', () => {
    const result = normalizeAcpElicitation({ mode: 'url', message: '   ', requestedSchema: undefined });
    expect(result.fallback).toBe(false);
    expect(result.form).toBeNull();
  });

  it('消息中与字段标题相同的段落只保留一次，连续重复段落去重', () => {
    const result = normalizeAcpElicitation(
      formRequest(
        {
          target: { type: 'string', title: '部署目标' },
        },
        ['target'],
        '部署目标\n\nStaging is green.\n\nStaging is green.\n\n请选择环境。',
      ),
    );
    expect(result.form?.message).toBe('Staging is green.\n\n请选择环境。');
  });

  it('anyOf 枚举保留标题', () => {
    const result = normalizeAcpElicitation(
      formRequest({
        mode: {
          type: 'string',
          title: '模式',
          anyOf: [
            { const: 'fast', title: '快速' },
            { const: 'safe', title: '安全' },
          ],
        },
      }),
    );
    expect(result.form?.fields[0]?.options).toEqual([
      { value: 'fast', title: '快速' },
      { value: 'safe', title: '安全' },
    ]);
  });
});

describe('dedupeElicitationMessage 文案去重', () => {
  it('全角/半角空白归一后仍视为同一段落', () => {
    expect(dedupeElicitationMessage('部署 目标\n\n部署  目标\n\n其他说明', ['部署 目标'])).toBe('其他说明');
  });
});

describe('buildElicitationResponse 响应决策', () => {
  const form: AcpElicitationForm = {
    message: '',
    fields: [
      { name: 'replicas', title: '副本数', type: 'integer', required: true, defaultValue: 2, other: false },
      { name: 'target', title: '目标', type: 'string', required: false, other: false },
    ],
    required: ['replicas'],
    schema: {},
  };

  it('初始值来自字段默认值', () => {
    expect(buildElicitationInitialValues(form)).toEqual({ replicas: 2 });
  });

  it('用户提交当前值', () => {
    const initial = buildElicitationInitialValues(form);
    const current = { ...initial, target: 'staging' };
    expect(buildElicitationResponse({ initial, current, action: 'accept' })).toEqual({
      action: 'accept',
      content: { replicas: 2, target: 'staging' },
    });
  });

  it('超时提交当前值', () => {
    const initial = buildElicitationInitialValues(form);
    const current = { ...initial, target: 'prod' };
    expect(buildElicitationResponse({ initial, current, action: 'accept', timedOut: true })).toEqual({
      action: 'accept',
      content: { replicas: 2, target: 'prod' },
    });
  });

  it('超时且无变更时取消，不改配置', () => {
    const initial = buildElicitationInitialValues(form);
    expect(buildElicitationResponse({ initial, current: { ...initial }, action: 'accept', timedOut: true })).toEqual({
      action: 'cancel',
    });
  });

  it('数组值按顺序比较变更', () => {
    expect(hasElicitationChanges({ list: ['a', 'b'] }, { list: ['b', 'a'] })).toBe(true);
    expect(hasElicitationChanges({ list: ['a', 'b'] }, { list: ['a', 'b'] })).toBe(false);
  });

  it('用户明确取消/拒绝原样回传', () => {
    expect(buildElicitationResponse({ initial: {}, current: { a: 'x' }, action: 'cancel' })).toEqual({ action: 'cancel' });
    expect(buildElicitationResponse({ initial: {}, current: { a: 'x' }, action: 'decline' })).toEqual({ action: 'decline' });
  });
});
