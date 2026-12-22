/**
 * registerGuiToolsBuiltin 单测：内置插件注册进 loader.builtins。
 *
 * 覆盖：
 *   - 注册后 loader.builtins['gui-tools'] 存在且插件 apply 可安装 13 个工具
 *   - 依赖解析失败：注册不跳过，插件激活时抛错（fail-closed）
 *   - 无 resolver 时注册跳过（告警）
 *   - 幂等：重复注册不覆盖
 */
import { registerGuiToolsBuiltin, resetGuiToolsBuiltin } from '../guiToolsBuiltin';
import type { GuiToolsHost } from '../guiPlugin';

/** 构造 loader 替身（builtins 表） */
function makeLoader(): { builtins: Record<string, unknown> } {
  return { builtins: {} as Record<string, unknown> };
}

/** 构造宿主依赖替身（tools 服务 + computerUse 锚点由 ctx 提供） */
function makeHost(): GuiToolsHost {
  return {
    toolsService: {
      get: () => ({ name: 'cua' }),
      execute: async () => ({ results: [], additionalContexts: [], concluded: false }),
    },
  };
}

/** 官方 cuaInputPreference 偏好替身 */
type PreferenceStub = {
  /** 当前是否禁止系统键鼠 */
  blocked: { get: () => boolean };
  /** 订阅偏好变化 */
  onChange: (listener: () => void) => () => void;
};

/** 已注册工具定义最小形状 */
type RegisteredTool = {
  /** 工具名 */
  name: string;
  /** 模型可见说明 */
  description: string;
  /** 参数 JSON Schema */
  parameters: Record<string, unknown>;
};

/** 构造 preset scope ctx 替身（tools.register + computerUse 锚点 + 可选系统键鼠偏好） */
function makeCtx(preference?: PreferenceStub): {
  ctx: Record<string, unknown>;
  registered: string[];
  definitions: Map<string, RegisteredTool>;
} {
  const registered: string[] = [];
  const definitions = new Map<string, RegisteredTool>();
  const ctx = {
    computerUse: { providerName: 'dsh-cua' },
    get: (name: string): unknown => (name === 'cuaInputPreference' ? preference : undefined),
    tools: {
      register: (def: RegisteredTool) => {
        registered.push(def.name);
        definitions.set(def.name, def);
        return () => {
          const index = registered.indexOf(def.name);
          if (index >= 0) {
            registered.splice(index, 1);
          }
          definitions.delete(def.name);
        };
      },
    },
  };
  return { ctx, registered, definitions };
}

describe('registerGuiToolsBuiltin', () => {
  afterEach(() => {
    resetGuiToolsBuiltin();
  });

  it('注册后插件声明 inject tools 并以 apply 安装 13 个工具（官方 pending 语义 + apply 形状契约）', () => {
    const loader = makeLoader();
    const registeredOk = registerGuiToolsBuiltin(loader, { resolveHost: () => makeHost() });
    expect(registeredOk).toBe(true);
    const plugin = loader.builtins['gui-tools'] as {
      inject?: string[];
      apply: (ctx: unknown) => () => void;
    };
    expect(plugin).toBeDefined();
    // info inject ['tools','computerUse']：官方 pending 语义——宿主服务未就绪时 entry
    //      保持 pending，audit 在宿主 loader settle 后重审计；preset scope 隔离域禁止
    //      未声明 inject 的服务属性读取
    expect(plugin.inject).toContain('tools');
    expect(plugin.inject).toContain('computerUse');
    const { ctx, registered } = makeCtx();
    const dispose = plugin.apply(ctx);
    expect(registered).toHaveLength(13);
    dispose();
    expect(registered).toHaveLength(0);
  });

  it('gui-tools 随 cuaInputPreference 联动：关闭时移除 useSystemInput 并重注册，开启后恢复', () => {
    const loader = makeLoader();
    registerGuiToolsBuiltin(loader, { resolveHost: () => makeHost() });
    const plugin = loader.builtins['gui-tools'] as { apply: (ctx: unknown) => () => void };
    let listeners: Array<() => void> = [];
    let blocked = false;
    const preference: PreferenceStub = {
      blocked: { get: () => blocked },
      onChange: (listener) => {
        listeners.push(listener);
        return () => {
          listeners = listeners.filter((item) => item !== listener);
        };
      },
    };
    const { ctx, registered, definitions } = makeCtx(preference);
    const dispose = plugin.apply(ctx);
    expect(registered).toHaveLength(13);
    /** 当前 gui_click 参数是否含 useSystemInput */
    const hasUseSystemInput = (): boolean => {
      const parameters = definitions.get('gui_click')?.parameters as { properties: Record<string, unknown> } | undefined;
      return parameters !== undefined && Object.prototype.hasOwnProperty.call(parameters.properties, 'useSystemInput');
    };
    expect(hasUseSystemInput()).toBe(true);
    // info 关闭开关（blocked=true）：工具重注册且模型看不到 useSystemInput
    blocked = true;
    for (const listener of [...listeners]) {
      listener();
    }
    expect(registered).toHaveLength(13);
    expect(hasUseSystemInput()).toBe(false);
    expect(definitions.get('gui_click')?.description).not.toContain('useSystemInput');
    // info 重新开启（blocked=false）：参数与说明恢复
    blocked = false;
    for (const listener of [...listeners]) {
      listener();
    }
    expect(hasUseSystemInput()).toBe(true);
    dispose();
    expect(registered).toHaveLength(0);
    expect(listeners).toHaveLength(0);
  });

  it('依赖解析失败：激活时抛错（fail-closed）', () => {
    const loader = makeLoader();
    registerGuiToolsBuiltin(loader, { resolveHost: () => undefined });
    const plugin = loader.builtins['gui-tools'] as { apply: (ctx: unknown) => () => void };
    expect(plugin).toBeDefined();
    const { ctx } = makeCtx();
    expect(() => plugin.apply(ctx)).toThrow(/宿主依赖解析为空/);
  });

  it('无 resolver 时注册跳过', () => {
    const loader = makeLoader();
    expect(registerGuiToolsBuiltin(loader, {})).toBe(false);
    expect(loader.builtins['gui-tools']).toBeUndefined();
  });

  it('幂等：重复注册不覆盖', () => {
    const loader = makeLoader();
    const first = { apply: (): void => undefined };
    loader.builtins['gui-tools'] = first;
    registerGuiToolsBuiltin(loader, { resolveHost: () => makeHost() });
    expect(loader.builtins['gui-tools']).toBe(first);
  });
});
