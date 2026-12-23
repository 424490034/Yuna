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

  it('顶层参数集合两侧一致且包含完整外置协议与简化协议参数', () => {
    const wire = Object.keys(BROWSER_CAPABILITY_PARAMETERS.properties as Record<string, unknown>)
      .sort();
    const zodKeys = Object.keys(readProperties(browserCapabilityInputSchema)).sort();
    expect(zodKeys).toEqual(wire);
    expect(zodKeys).toEqual(expect.arrayContaining(['app', 'argv', 'chain', 'allowed_domains', 'operation', 'full_page']));
  });

  it('两侧顶层必填字段均为 action', () => {
    expect(BROWSER_CAPABILITY_PARAMETERS.required).toEqual(['action']);
    expect(browserCapabilityInputSchema.safeParse({}).success).toBe(false);
    expect(browserCapabilityInputSchema.safeParse({ action: 'status' }).success).toBe(true);
  });

  it('完整协议动作与简化协议动作均被主进程入参校验接受', () => {
    expect(
      browserCapabilityInputSchema.safeParse({
        action: 'call',
        chain: [{ method: 'ariaSnapshot', args: [] }],
      }).success,
    ).toBe(true);
    expect(browserCapabilityInputSchema.safeParse({ action: 'tabs' }).success).toBe(true);
    expect(browserCapabilityInputSchema.safeParse({ action: 'console', limit: 20 }).success).toBe(true);
    expect(browserCapabilityInputSchema.safeParse({ action: 'snapshot' }).success).toBe(true);
  });

  it('非法动作被主进程入参校验拒绝', () => {
    expect(browserCapabilityInputSchema.safeParse({ action: 'mystery' }).success).toBe(false);
  });
});
