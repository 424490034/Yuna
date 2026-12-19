// info 统一浏览器能力 schema 一致性测试：主进程 zod 与 worker wire 必须同口径

import { z } from 'zod';

import { BROWSER_CAPABILITY_PARAMETERS } from '../../../../ai/tools/ide/capabilityToolCatalog';
import { browserCapabilityInputSchema } from '../capabilityToolSchemas';

/** 读取 JSON Schema 的顶层属性视图 */
function readProperties(schema: z.ZodType): Record<string, Record<string, unknown>> {
  const json = z.toJSONSchema(schema, { io: 'input' }) as {
    properties?: Record<string, Record<string, unknown>>;
  };
  return json.properties ?? {};
}

describe('统一浏览器能力 schema 一致性', () => {
  it('动作枚举两侧一致', () => {
    const wire = (BROWSER_CAPABILITY_PARAMETERS.properties as Record<string, { enum?: string[] }>)
      .action;
    const zodAction = readProperties(browserCapabilityInputSchema).action;
    expect(zodAction.enum).toEqual(wire?.enum);
  });

  it('act 操作枚举两侧一致', () => {
    const wire = (
      BROWSER_CAPABILITY_PARAMETERS.properties as Record<string, { enum?: string[] }>
    ).operation;
    const zodOperation = readProperties(browserCapabilityInputSchema).operation;
    expect(zodOperation.enum).toEqual(wire?.enum);
  });

  it('顶层参数集合两侧一致且没有后端浏览器选择入口', () => {
    const wire = Object.keys(BROWSER_CAPABILITY_PARAMETERS.properties as Record<string, unknown>)
      .sort();
    const zodKeys = Object.keys(readProperties(browserCapabilityInputSchema)).sort();
    expect(zodKeys).toEqual(wire);
    expect(zodKeys).not.toContain('app');
    expect(zodKeys).not.toContain('argv');
  });

  it('两侧顶层必填字段均为 action', () => {
    expect(BROWSER_CAPABILITY_PARAMETERS.required).toEqual(['action']);
    expect(browserCapabilityInputSchema.safeParse({}).success).toBe(false);
    expect(browserCapabilityInputSchema.safeParse({ action: 'status' }).success).toBe(true);
  });

  it('非法动作被主进程入参校验拒绝', () => {
    expect(browserCapabilityInputSchema.safeParse({ action: 'targets' }).success).toBe(false);
    expect(browserCapabilityInputSchema.safeParse({ action: 'console' }).success).toBe(false);
  });
});
