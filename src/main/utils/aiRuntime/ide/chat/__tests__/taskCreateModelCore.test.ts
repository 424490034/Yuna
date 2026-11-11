/**
 * taskCreateModelCore 单测。
 *
 * 覆盖：空值归一、能力开关拒绝、未知/不可用模型拒绝、
 * 能力开启时声明 model 字段、能力关闭时不声明但校验仍保留 model。
 */

import {
  buildTaskCreateInputSchema,
  buildTaskCreateToolDescription,
  judgeSubagentModelRequest,
  judgeSubagentModelSelection,
  normalizeSubagentModelSelection,
  resolveTaskBatchModelValue,
  TASK_CREATE_MODEL_DESCRIPTION_SUFFIX,
} from '../taskCreateModelCore';

/** 读取 AI SDK schema 包装的 JSON Schema 广告面 */
function readAdvertisedSchema(schema: { jsonSchema: unknown }): Record<string, unknown> {
  const advertised = schema.jsonSchema;
  expect(typeof advertised).toBe('object');
  return advertised as Record<string, unknown>;
}

/** 读取 JSON Schema 的属性表 */
function readProperties(advertised: Record<string, unknown>): Record<string, unknown> {
  const properties = advertised.properties;
  expect(typeof properties).toBe('object');
  return properties as Record<string, unknown>;
}

/** 读取批量子任务项的属性表 */
function readBatchItemProperties(advertised: Record<string, unknown>): Record<string, unknown> {
  const properties = readProperties(advertised);
  const tasks = properties.tasks as Record<string, unknown>;
  const items = tasks.items as Record<string, unknown>;
  return readProperties(items);
}

/** 读取 validate 成功后的值 */
function readValidatedValue(schema: { validate?: (value: unknown) => unknown }, value: unknown): unknown {
  expect(typeof schema.validate).toBe('function');
  const result = schema.validate!(value) as { success: boolean; value?: unknown };
  expect(result.success).toBe(true);
  return result.value;
}

describe('normalizeSubagentModelSelection', () => {
  it('未指定：undefined/null 归一为未指定', () => {
    expect(normalizeSubagentModelSelection(undefined)).toEqual({ kind: 'unspecified' });
    expect(normalizeSubagentModelSelection(null)).toEqual({ kind: 'unspecified' });
  });

  it('空串与纯空白归一为未指定', () => {
    expect(normalizeSubagentModelSelection('')).toEqual({ kind: 'unspecified' });
    expect(normalizeSubagentModelSelection('   ')).toEqual({ kind: 'unspecified' });
  });

  it('空数组归一为未指定，非空数组视为非法', () => {
    expect(normalizeSubagentModelSelection([])).toEqual({ kind: 'unspecified' });
    expect(normalizeSubagentModelSelection(['m-1']).kind).toBe('invalid');
  });

  it('非空字符串去首尾空白后作为选择器', () => {
    expect(normalizeSubagentModelSelection('  provider/model-1  ')).toEqual({
      kind: 'selected',
      selector: 'provider/model-1',
    });
  });

  it('非字符串值视为非法', () => {
    expect(normalizeSubagentModelSelection(42).kind).toBe('invalid');
    expect(normalizeSubagentModelSelection(true).kind).toBe('invalid');
  });
});

describe('judgeSubagentModelRequest', () => {
  it('未指定（含空串/空白/空数组）能力关闭时仍放行且不带选择器', () => {
    for (const value of [undefined, '', '   ', []]) {
      expect(judgeSubagentModelRequest({ value, capabilityEnabled: false })).toEqual({ ok: true });
    }
  });

  it('能力关闭时传入实质模型值：派发前拒绝', () => {
    const verdict = judgeSubagentModelRequest({ value: 'provider/model-1', capabilityEnabled: false });
    expect(verdict.ok).toBe(false);
    expect(verdict.ok ? '' : verdict.message).toContain('未启用');
  });

  it('能力开启时空白值归一为未指定', () => {
    expect(judgeSubagentModelRequest({ value: '  ', capabilityEnabled: true })).toEqual({ ok: true });
  });

  it('能力开启时非法类型拒绝', () => {
    const verdict = judgeSubagentModelRequest({ value: ['m-1'], capabilityEnabled: true });
    expect(verdict.ok).toBe(false);
  });

  it('能力开启时非空字符串放行并返回选择器', () => {
    expect(judgeSubagentModelRequest({ value: ' m-1 ', capabilityEnabled: true })).toEqual({
      ok: true,
      selector: 'm-1',
    });
  });
});

describe('resolveTaskBatchModelValue', () => {
  it('子任务项有实质模型时以项为准', () => {
    expect(resolveTaskBatchModelValue({ itemValue: 'm-item', rootValue: 'm-root' })).toBe('m-item');
  });

  it('子任务项未指定（空串/空数组）时继承调用级默认模型', () => {
    expect(resolveTaskBatchModelValue({ itemValue: '', rootValue: 'm-root' })).toBe('m-root');
    expect(resolveTaskBatchModelValue({ itemValue: [], rootValue: 'm-root' })).toBe('m-root');
    expect(resolveTaskBatchModelValue({ itemValue: undefined, rootValue: 'm-root' })).toBe('m-root');
  });

  it('两侧都未指定时返回 undefined', () => {
    expect(resolveTaskBatchModelValue({ itemValue: '  ', rootValue: '' })).toBeUndefined();
  });

  it('子任务项非法值原样下传（交由逐项派发前拒绝）', () => {
    expect(resolveTaskBatchModelValue({ itemValue: ['m-item'], rootValue: 'm-root' })).toEqual(['m-item']);
  });
});

describe('judgeSubagentModelSelection', () => {
  it('未知模型拒绝', () => {
    const verdict = judgeSubagentModelSelection({
      selector: 'missing-model',
      configuredModelIds: ['m-1'],
      resolution: { ok: true, entryId: 'missing-model' },
    });
    expect(verdict.ok).toBe(false);
    expect(verdict.ok ? '' : verdict.message).toContain('未在 IDE 模型设置中配置');
  });

  it('解析失败拒绝并带原因', () => {
    const verdict = judgeSubagentModelSelection({
      selector: 'm-1',
      configuredModelIds: ['m-1'],
      resolution: { ok: false, error: '缺少凭据' },
    });
    expect(verdict.ok).toBe(false);
    expect(verdict.ok ? '' : verdict.message).toContain('缺少凭据');
  });

  it('解析命中其他模型（降级）拒绝', () => {
    const verdict = judgeSubagentModelSelection({
      selector: 'm-1',
      configuredModelIds: ['m-1', 'm-2'],
      resolution: { ok: true, entryId: 'm-2' },
    });
    expect(verdict.ok).toBe(false);
    expect(verdict.ok ? '' : verdict.message).toContain('m-2');
  });

  it('配置存在且解析命中同一模型时放行', () => {
    expect(
      judgeSubagentModelSelection({
        selector: 'm-1',
        configuredModelIds: ['m-1'],
        resolution: { ok: true, entryId: 'm-1' },
      }),
    ).toEqual({ ok: true });
  });
});

describe('buildTaskCreateToolDescription', () => {
  it('能力开启时追加按调用模型说明', () => {
    expect(buildTaskCreateToolDescription('base', true)).toBe(`base${TASK_CREATE_MODEL_DESCRIPTION_SUFFIX}`);
  });

  it('能力关闭时描述不出现按调用模型说明', () => {
    expect(buildTaskCreateToolDescription('base', false)).toBe('base');
  });
});

describe('buildTaskCreateInputSchema', () => {
  it('能力开启：顶层与批量子任务项均声明 model', () => {
    const advertised = readAdvertisedSchema(buildTaskCreateInputSchema({ advertiseModel: true }));
    expect(readProperties(advertised).model).toBeDefined();
    expect(readBatchItemProperties(advertised).model).toBeDefined();
  });

  it('隔离能力可用：顶层与批量子任务项均声明 isolated', () => {
    const advertised = readAdvertisedSchema(
      buildTaskCreateInputSchema({ advertiseModel: false, advertiseIsolated: true }),
    );
    expect(readProperties(advertised).isolated).toBeDefined();
    expect(readBatchItemProperties(advertised).isolated).toBeDefined();
  });

  it('隔离能力不可用：广告面不声明 isolated（顶层与批量子任务项）', () => {
    const advertised = readAdvertisedSchema(buildTaskCreateInputSchema({ advertiseModel: false }));
    expect(readProperties(advertised).isolated).toBeUndefined();
    expect(readBatchItemProperties(advertised).isolated).toBeUndefined();
  });

  it('隔离能力不可用：校验仍保留擅自传入的 isolated（不被静默丢弃）', () => {
    const schema = buildTaskCreateInputSchema({ advertiseModel: false });
    const parsed = readValidatedValue(schema, { prompt: 'task', isolated: true }) as {
      isolated?: unknown;
    };
    expect(parsed.isolated).toBe(true);
    const batchParsed = readValidatedValue(schema, {
      tasks: [{ prompt: 'task', isolated: true }],
    }) as { tasks?: Array<{ isolated?: unknown }> };
    expect(batchParsed.tasks?.[0]?.isolated).toBe(true);
  });

  it('能力关闭：广告面不声明 model（顶层与批量子任务项）', () => {
    const advertised = readAdvertisedSchema(buildTaskCreateInputSchema({ advertiseModel: false }));
    expect(readProperties(advertised).model).toBeUndefined();
    expect(readBatchItemProperties(advertised).model).toBeUndefined();
  });

  it('能力关闭：校验仍保留擅自传入的 model（不被静默丢弃）', () => {
    const schema = buildTaskCreateInputSchema({ advertiseModel: false });
    const parsed = readValidatedValue(schema, { prompt: 'task', model: 'provider/model-1' }) as {
      model?: unknown;
    };
    expect(parsed.model).toBe('provider/model-1');
  });

  it('能力关闭：批量子任务项擅自传入的 model 同样保留', () => {
    const schema = buildTaskCreateInputSchema({ advertiseModel: false });
    const parsed = readValidatedValue(schema, {
      tasks: [{ prompt: 'task', model: 'provider/model-1' }],
    }) as { tasks?: Array<{ model?: unknown }> };
    expect(parsed.tasks?.[0]?.model).toBe('provider/model-1');
  });

  it('能力关闭：除 model 外的未知键仍被剔除', () => {
    const schema = buildTaskCreateInputSchema({ advertiseModel: false });
    const parsed = readValidatedValue(schema, { prompt: 'task', model: 'm-1', stray: true }) as {
      stray?: unknown;
      model?: unknown;
    };
    expect(parsed.stray).toBeUndefined();
    expect(parsed.model).toBe('m-1');
  });

  it('能力开启：空数组占位通过校验并原样交给归一（不报错）', () => {
    const schema = buildTaskCreateInputSchema({ advertiseModel: true });
    const parsed = readValidatedValue(schema, { prompt: 'task', model: [] }) as { model?: unknown };
    expect(normalizeSubagentModelSelection(parsed.model)).toEqual({ kind: 'unspecified' });
  });
});
