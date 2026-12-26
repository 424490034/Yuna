/**
 * dshThemeService — DSH 客户端主题服务（ctx.theme）的宿主实现。
 *
 * 提供 DSH 客户端主题服务：主题注册表、偏好（system 或主题 id）、不可变快照、
 * `theme/change` 事件与令牌覆盖层。主题插件以 `--dsw-*` 语义令牌描述外观，
 * 本宿主壳体消费 `--void-*`，故快照变更时由 dshThemeHostApply 映射到宿主令牌。
 */
import { createDshThemePresenter, type DshThemePresenter } from './dshThemeHostApply';
import {
  BUILTIN_DARK_THEME,
  BUILTIN_LIGHT_THEME,
  DEFAULT_THEME_PREFERENCE,
  normalizeThemeOverrides,
  prefersDarkScheme,
  type DshThemeColorScheme,
  type DshThemeDefinition,
  type DshThemeService,
  type DshThemeSnapshot,
  type DshThemeTokenInspection,
  type DshThemeTokenOverride,
} from './dshThemeContracts';

export type {
  DshThemeColorScheme,
  DshThemeDefinition,
  DshThemeService,
  DshThemeSnapshot,
  DshThemeTokenInspection,
  DshThemeTokenOverride,
};
export type { DshThemePresenter } from './dshThemeHostApply';

/** 令牌覆盖层（seq 单调递增作为叠加顺序） */
interface DshThemeOverrideLayer {
  /** 叠加序号 */
  seq: number;
  /** 已校验的覆盖令牌 */
  tokens: Record<string, DshThemeTokenOverride>;
}

/**
 * 创建主题服务实例
 *
 * @param emit 宿主事件派发函数（`theme/change` 经此广播给插件 ctx.on 订阅者）
 * @param presenter 宿主外观呈现器
 * @returns 主题服务
 */
export function createDshThemeService(
  emit: (name: string, payload?: unknown) => void,
  presenter: DshThemePresenter = createDshThemePresenter(),
): DshThemeService {
  /** 已注册主题（内置 light/dark 常驻头部） */
  let themes: DshThemeDefinition[] = [BUILTIN_LIGHT_THEME, BUILTIN_DARK_THEME];
  /** 当前偏好 */
  let preference = DEFAULT_THEME_PREFERENCE;
  /** 快照版本号 */
  let revision = 0;
  /** 覆盖层（source → layer） */
  const overrides = new Map<string, DshThemeOverrideLayer>();
  /** 覆盖层序号分配器 */
  let overrideSeq = 0;

  /** 解析当前生效主题（偏好指向未注册主题时回落内置明暗） */
  const resolveActive = (): DshThemeDefinition => {
    const dark = prefersDarkScheme();
    const resolvedId = preference === 'system' ? (dark ? 'dark' : 'light') : preference;
    const found = themes.find((theme) => theme.id === resolvedId);
    if (found) {
      return found;
    }
    return dark ? BUILTIN_DARK_THEME : BUILTIN_LIGHT_THEME;
  };

  /** 把覆盖层按 seq 叠加到生效主题上 */
  const composeActive = (active: DshThemeDefinition): DshThemeDefinition => {
    if (overrides.size === 0) {
      return active;
    }
    const tokens: Record<string, string> = { ...active.tokens };
    for (const layer of [...overrides.values()].sort((left, right) => left.seq - right.seq)) {
      for (const [name, modes] of Object.entries(layer.tokens)) {
        tokens[name] = modes[active.colorScheme];
      }
    }
    return Object.freeze({ ...active, tokens: Object.freeze(tokens) });
  };

  /** 构建当前快照 */
  const buildSnapshot = (): DshThemeSnapshot =>
    Object.freeze({
      preference,
      active: composeActive(resolveActive()),
      themes: Object.freeze([...themes]),
      revision,
      // info 官方 ui-layout ThemePresenter 读取 fontSizes/fontFamilies；取 IDE 常用内容字号与系统字体栈
      fontSizes: Object.freeze({ text: 13, code: 12, terminal: 12 }),
      fontFamilies: Object.freeze({
        text: 'system-ui, -apple-system, "Segoe UI", sans-serif',
        code: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
        terminal: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
      }),
    });

  /** 当前快照引用（变更前保持稳定） */
  let snapshot: DshThemeSnapshot = buildSnapshot();

  /** 变更发布：重建快照、同步宿主外观并广播 theme/change */
  const publish = (): void => {
    revision += 1;
    snapshot = buildSnapshot();
    presenter.present(snapshot.active);
    emit('theme/change', snapshot);
  };

  // info 创建时同步一次宿主呈现：交还内置主题（清理先前可能残留的主题接管）
  presenter.present(snapshot.active);

  return {
    getTheme(): DshThemeSnapshot {
      return snapshot;
    },
    exportInspectTokens(): DshThemeTokenInspection[] {
      const names = new Set<string>();
      for (const theme of themes) {
        for (const name of Object.keys(theme.tokens)) {
          names.add(name);
        }
      }
      for (const layer of overrides.values()) {
        for (const name of Object.keys(layer.tokens)) {
          names.add(name);
        }
      }
      return [...names]
        .sort((left, right) => left.localeCompare(right))
        .map((name) => ({
          name,
          description: 'Theme token registered by the current Client composition.',
          valueType: 'CSS value',
          requiresLightAndDark: true,
          cssVariable: name,
        }));
    },
    setTheme(id: string): void {
      if (id !== 'system' && !themes.some((theme) => theme.id === id)) {
        throw new Error(`theme "${id}" is not registered`);
      }
      if (preference === id) {
        return;
      }
      preference = id;
      publish();
    },
    register(definition: DshThemeDefinition): () => void {
      if (!definition || typeof definition.id !== 'string' || !definition.id.trim()) {
        throw new TypeError('theme id must be a non-empty string');
      }
      if (definition.id === 'system') {
        throw new Error('"system" is a preference, not a registrable theme id');
      }
      if (themes.some((theme) => theme.id === definition.id)) {
        throw new Error(`theme "${definition.id}" is already registered`);
      }
      const rawTokens =
        definition.tokens && typeof definition.tokens === 'object' ? definition.tokens : {};
      const tokens: Record<string, string> = {};
      for (const [name, value] of Object.entries(rawTokens)) {
        if (typeof value === 'string' && value.trim()) {
          tokens[name] = value;
        }
      }
      const colorScheme: DshThemeColorScheme =
        definition.colorScheme === 'dark' ? 'dark' : 'light';
      const theme: DshThemeDefinition = Object.freeze({
        id: definition.id,
        colorScheme,
        tokens: Object.freeze(tokens),
      });
      themes = [...themes, theme];
      publish();
      let disposed = false;
      return (): void => {
        if (disposed) {
          return;
        }
        disposed = true;
        if (!themes.some((item) => item.id === theme.id)) {
          return;
        }
        themes = themes.filter((item) => item.id !== theme.id);
        if (preference === theme.id) {
          preference = DEFAULT_THEME_PREFERENCE;
        }
        publish();
      };
    },
    overrideTokens(
      source: string,
      tokens: Record<string, DshThemeTokenOverride>,
    ): () => void {
      const layer: DshThemeOverrideLayer = {
        seq: overrideSeq,
        tokens: normalizeThemeOverrides(source, tokens),
      };
      overrideSeq += 1;
      overrides.set(source, layer);
      publish();
      return (): void => {
        if (overrides.get(source) !== layer) {
          return;
        }
        overrides.delete(source);
        publish();
      };
    },
  };
}

/** 进程级共享服务实例（所有插件 ctx.theme 同口径） */
let sharedService: DshThemeService | null = null;

/**
 * 取共享主题服务（首次调用绑定事件派发器）
 *
 * @param emit 宿主事件派发函数
 * @returns 共享主题服务
 */
export function getDshThemeService(
  emit: (name: string, payload?: unknown) => void,
): DshThemeService {
  if (!sharedService) {
    sharedService = createDshThemeService(emit);
  }
  return sharedService;
}

/** 重置共享服务（测试用） */
export function resetDshThemeServiceForTest(): void {
  sharedService = null;
}
