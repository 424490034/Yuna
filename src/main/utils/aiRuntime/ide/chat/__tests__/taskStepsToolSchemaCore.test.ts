/**
 * taskStepsToolSchemaCore 单测。
 *
 * 覆盖：steps/autoParallel 广告面、依赖图校验、空 prompt 与超限拒绝，
 * 以及能力关闭时步骤级 model 不广告但校验仍保留。
 */

import { buildTaskCreateInputSchema } from '../taskCreateModelCore';

/** 校验结果形状 */
interface ValidateResult {
  /** 是否通过 */
  success: boolean;
  /** 归一后的值 */
  value?: Record<string, unknown>;
}

/** 读取广告面属性表 */
function readProperties(schema: { jsonSchema: unknown }): Record<string, unknown> {
  const advertised = schema.jsonSchema as { properties?: Record<string, unknown> };
  expect(advertised.properties).toBeDefined();
  return advertised.properties ?? {};
}

/** 读取 steps 项属性表 */
function readStepProperties(schema: { jsonSchema: unknown }): Record<string, unknown> {
  const steps = readProperties(schema).steps as {
    items?: { properties?: Record<string, unknown> };
  };
  expect(steps.items?.properties).toBeDefined();
  return steps.items?.properties ?? {};
}

/** 调用 schema 校验 */
function validate(value: unknown): ValidateResult {
  const schema = buildTaskCreateInputSchema({ advertiseModel: false, advertiseIsolated: false });
  const runner = schema as { validate?: (input: unknown) => ValidateResult };
  expect(typeof runner.validate).toBe('function');
  return runner.validate?.(value) as ValidateResult;
}

describe('TaskCreate steps schema', () => {
  it('广告面声明 steps 与 autoParallel，步骤项含依赖字段', () => {
    const schema = buildTaskCreateInputSchema({ advertiseModel: false, advertiseIsolated: false });
    const properties = readProperties(schema);
    expect(properties.steps).toBeDefined();
    expect(properties.autoParallel).toBeDefined();
    const stepProperties = readStepProperties(schema);
    expect(stepProperties.prompt).toBeDefined();
    expect(stepProperties.dependsOn).toBeDefined();
    // info 能力关闭时步骤级 model/isolated 不对外声明
    expect(stepProperties.model).toBeUndefined();
    expect(stepProperties.isolated).toBeUndefined();
  });

  it('校验接受依赖图与自动并行配置', () => {
    const result = validate({
      steps: [
        { id: 'a', prompt: 'a' },
        { id: 'b', prompt: 'b', dependsOn: ['a'] },
      ],
      autoParallel: { maxConcurrency: 2, failurePolicy: 'continue' },
    });
    expect(result.success).toBe(true);
    expect(result.value?.steps).toEqual([
      { id: 'a', prompt: 'a' },
      { id: 'b', prompt: 'b', dependsOn: ['a'] },
    ]);
  });

  it('校验拒绝空 prompt', () => {
    expect(validate({ steps: [{ id: 'a', prompt: '' }] }).success).toBe(false);
  });

  it('校验拒绝超过上限的步骤数', () => {
    const steps = Array.from({ length: 17 }, (_, index) => ({
      id: `step-${index}`,
      prompt: `p${index}`,
    }));
    expect(validate({ steps }).success).toBe(false);
  });
});
