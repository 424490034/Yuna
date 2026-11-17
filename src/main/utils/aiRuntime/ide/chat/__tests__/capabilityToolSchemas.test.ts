/**
 * 能力工具 schema 一致性测试：主进程 zod 入参与 worker wire schema 必须同源
 *
 * 覆盖：动作枚举 / 顶层参数集合 / 方法链单步必填 / 嵌套子参数集合
 * 目的：两侧 schema 漂移会让能力包校验失败（模型侧只见不透明错误），须在单测层面拦住
 */
import { z } from 'zod';

import {
  BROWSER_CAPABILITY_PARAMETERS,
  COMPUTER_CAPABILITY_PARAMETERS,
} from '../../../../ai/tools/ide/capabilityToolCatalog';
import {
  browserCapabilityInputSchema,
  computerCapabilityInputSchema,
} from '../capabilityToolSchemas';

/** wire schema 属性视图 */
interface WireProperties {
  action?: { enum?: string[] };
  chain?: { items?: { required?: string[] } };
  app?: { type?: string };
  viewport?: { properties?: Record<string, unknown> };
}

/** 取 wire schema 的属性视图 */
function readWire(shape: Record<string, unknown>): WireProperties {
  return (shape.properties ?? {}) as WireProperties;
}

/** zod schema 转 JSON Schema（取动作枚举 / 参数集合 / 链单步必填 / 嵌套子参数） */
function readZod(schema: z.ZodType): {
  action?: { enum?: string[] };
  chain?: { items?: { required?: string[] } };
  app?: { type?: string };
  viewport?: { properties?: Record<string, unknown> };
} {
  const json = z.toJSONSchema(schema, { io: 'input' }) as {
    properties?: Record<string, unknown>;
  };
  return json.properties ?? {};
}

describe('能力工具 schema 一致性', () => {
  it('外置浏览器动作枚举两侧一致', () => {
    const wire = readWire(BROWSER_CAPABILITY_PARAMETERS).action;
    const zod = readZod(browserCapabilityInputSchema).action as { enum?: string[] };
    expect(zod.enum).toEqual(wire?.enum);
  });

  it('外置浏览器顶层参数集合两侧一致', () => {
    const wire = Object.keys(readWire(BROWSER_CAPABILITY_PARAMETERS)).sort();
    const zod = Object.keys(readZod(browserCapabilityInputSchema)).sort();
    expect(zod).toEqual(wire);
  });

  it('外置浏览器方法链单步：wire 要求 method 与 args，zod 保留 args 默认值', () => {
    const wire = readWire(BROWSER_CAPABILITY_PARAMETERS).chain;
    const zod = readZod(browserCapabilityInputSchema).chain as {
      items?: { required?: string[] };
    };
    expect(wire?.items?.required).toEqual(expect.arrayContaining(['method', 'args']));
    expect(zod.items?.required).toContain('method');
    // info zod 侧默认 []：顶层工具容错；xd 设备链由 worker 归一
    expect(zod.items?.required).not.toContain('args');
  });

  it('外置浏览器 app 在 wire 与 zod 均为字符串后端选择', () => {
    const wire = readWire(BROWSER_CAPABILITY_PARAMETERS).app;
    const zod = readZod(browserCapabilityInputSchema).app;
    expect(wire?.type).toBe('string');
    expect(zod?.type).toBe('string');
  });

  it('外置浏览器 viewport 子参数集合两侧一致', () => {
    const wire = Object.keys(
      readWire(BROWSER_CAPABILITY_PARAMETERS).viewport?.properties ?? {},
    ).sort();
    const zod = Object.keys(
      (readZod(browserCapabilityInputSchema).viewport as { properties?: Record<string, unknown> })
        ?.properties ?? {},
    ).sort();
    expect(zod).toEqual(wire);
  });

  it('电脑操作动作枚举两侧一致', () => {
    const wire = readWire(COMPUTER_CAPABILITY_PARAMETERS).action;
    const zod = readZod(computerCapabilityInputSchema).action as { enum?: string[] };
    expect(zod.enum).toEqual(wire?.enum);
  });

  it('电脑操作顶层参数集合两侧一致', () => {
    const wire = Object.keys(readWire(COMPUTER_CAPABILITY_PARAMETERS)).sort();
    const zod = Object.keys(readZod(computerCapabilityInputSchema)).sort();
    expect(zod).toEqual(wire);
  });

  it('电脑操作方法链单步：wire 要求 method 与 args，zod 保留 args 默认值', () => {
    const wire = readWire(COMPUTER_CAPABILITY_PARAMETERS).chain;
    const zod = readZod(computerCapabilityInputSchema).chain as {
      items?: { required?: string[] };
    };
    expect(wire?.items?.required).toEqual(expect.arrayContaining(['method', 'args']));
    expect(zod.items?.required).toContain('method');
    expect(zod.items?.required).not.toContain('args');
  });

  it('两侧顶层必填字段均为 action', () => {
    expect(BROWSER_CAPABILITY_PARAMETERS.required).toEqual(['action']);
    expect(COMPUTER_CAPABILITY_PARAMETERS.required).toEqual(['action']);
  });

  it('方法链单步 args 在 wire 契约必填，zod 解析仍可省略并补空数组', () => {
    const browserStep = readWire(BROWSER_CAPABILITY_PARAMETERS).chain?.items?.required;
    const computerStep = readWire(COMPUTER_CAPABILITY_PARAMETERS).chain?.items?.required;
    expect(browserStep).toContain('args');
    expect(computerStep).toContain('args');
    const browser = browserCapabilityInputSchema.parse({
      action: 'call',
      chain: [{ method: 'text' }],
    }) as unknown as { chain: Array<{ args: unknown[] }> };
    const computer = computerCapabilityInputSchema.parse({
      action: 'call',
      chain: [{ method: 'windows' }],
    }) as unknown as { chain: Array<{ args: unknown[] }> };
    expect(browser.chain[0]?.args).toEqual([]);
    expect(computer.chain[0]?.args).toEqual([]);
  });

  it('浏览器关键入参齐备（复用系统 Chrome 所需的 CDP / relay 通道）', () => {
    const wire = readWire(BROWSER_CAPABILITY_PARAMETERS);
    expect(wire.app?.type).toBe('string');
    expect(Object.keys(wire)).toEqual(
      expect.arrayContaining([
        'app',
        'argv',
        'target',
        'viewport',
        'wait_until',
        'dialogs',
        'allowed_domains',
        'init_scripts',
        'downloads',
        'user_agent',
        'insecure',
        'persist',
      ]),
    );
    expect(Object.keys(wire)).not.toContain('ignore_https_errors');
    expect(Object.keys(wire)).not.toContain('allow_file_access');
  });
});
