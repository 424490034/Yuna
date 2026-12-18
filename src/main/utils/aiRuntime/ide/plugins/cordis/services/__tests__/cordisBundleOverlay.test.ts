/**
 * @jest-environment node
 */
/**
 * cordisBundleOverlay 用例：官方组合行 + 宿主 overlay 的组装语义。
 *
 * overlay 按 id 定位行：config 整行替换（官方 patch 语义）、disabled 覆盖、
 * 布尔禁用行在组装期剔除；`!!js` 表达式禁用态原样透传（求值归 Loader）。
 */
import { readBundlePatchRowsFromDir, type CordisBundlePatchRow } from '../../cordisBaseBundlePatch';
import { composeBundleRows, readRowDisabledExpr } from '../cordisBundleOverlay';

describe('composeBundleRows（真实 dsh-base 数据源）', () => {
  const rows = composeBundleRows();

  it('产出非空组合行且官方行 id 唯一', () => {
    expect(rows.length).toBeGreaterThan(50);
    const ids = new Set(rows.map((row) => row.id));
    expect(ids.size).toBe(rows.length);
  });

  it('布尔禁用行被剔除（如 otel / tool-bash）', () => {
    const ids = new Set(rows.map((row) => row.id));
    expect(ids.has('otel')).toBe(false);
    expect(ids.has('tool-bash')).toBe(false);
    expect(ids.has('session-telemetry-otel')).toBe(false);
  });

  it('宿主等价实现覆盖的行被禁用（如 approval / commands / jobs）', () => {
    const ids = new Set(rows.map((row) => row.id));
    expect(ids.has('approval')).toBe(false);
    expect(ids.has('commands')).toBe(false);
    expect(ids.has('jobs')).toBe(false);
  });

  it('表达式禁用行原样透传标记（求值归 Loader）', () => {
    // info base 原始数据里无表达式禁用行存活（宿主 overlay 已把 plugin-manager 等改为布尔禁用）；
    // info 但 readRowDisabledExpr 的透传契约仍需作用于标记行
    const exprRow: CordisBundlePatchRow = {
      id: 'x',
      name: 'x-pkg',
      disabled: { __jsExpr: "!ctx.get('profileContext')" },
    };
    expect(readRowDisabledExpr(exprRow)).toEqual({ __jsExpr: "!ctx.get('profileContext')" });
    expect(readRowDisabledExpr({ id: 'y', name: 'y-pkg' })).toBeUndefined();
  });

  it('overlay config 覆盖官方默认（system-prompt 不注入官方身份段）', () => {
    const row = rows.find((entry) => entry.id === 'system-prompt');
    expect(row?.config).toMatchObject({ includeHarnessIdentity: false, personaPrefix: '' });
  });

  it('repeat-tool-reminder 官方行保持启用且携带阈值配置', () => {
    const row = rows.find((entry) => entry.id === 'repeat-tool-reminder');
    expect(row).toBeDefined();
    expect(row?.disabled).toBeUndefined();
    expect(row?.config).toMatchObject({
      thresholds: [3, 5, 8],
      exclude: ['todo_write', 'team_task_update', 'update_goal'],
    });
  });

  it('CUA provider 行固定 screenshotTarget 目标（2000 长边 / 768KiB）', () => {
    const groupRow = rows.find((row) => row.id === 'cua-runtime');
    const children = (groupRow?.config ?? []) as Array<Record<string, unknown>>;
    const windows = children.find((child) => child.id === 'cua-windows');
    const macOS = children.find((child) => child.id === 'cua-macos');
    expect((windows?.config as Record<string, unknown>)?.screenshotTarget).toEqual({
      longEdge: 2000,
      maxBytes: 786_432,
    });
    expect((macOS?.config as Record<string, unknown>)?.screenshotTarget).toEqual({
      longEdge: 2000,
      maxBytes: 786_432,
    });
  });

  it('credentials 行携带宿主数据目录落盘路径', () => {
    const row = rows.find((entry) => entry.id === 'credentials');
    expect(row?.config).toMatchObject({ watch: true });
    const config = row?.config;
    const credentialPath = config && !Array.isArray(config) ? config.path : undefined;
    expect(String(credentialPath)).toContain('dsh-credentials');
  });

  it('官方数据源真实可读（dsh-base 已安装）', () => {
    expect(readBundlePatchRowsFromDir).toBeDefined();
    expect(rows.some((row) => row.id === 'llm')).toBe(true);
  });

  it('追加桌面控制（CUA）行：开关行 + 组行与平台子行', () => {
    // info 共享纹理桥行（frame-forwarding 的 ctx.sharedTexture 来源）
    expect(rows.find((row) => row.id === 'shared-texture')?.name).toBe('@deepseek-ai/dsh-shared-texture');
    const uiCua = rows.find((row) => row.id === 'ui-cua');
    expect(uiCua?.name).toBe('@deepseek-ai/dsh-cua');
    // info 非 darwin/win32 平台整行表达式禁用（求值归 Loader）
    expect(readRowDisabledExpr(uiCua ?? { id: 'x', name: 'y' })).toEqual({
      __jsExpr: "process.platform !== 'darwin' && process.platform !== 'win32'",
    });

    const groupRow = rows.find((row) => row.id === 'cua-runtime');
    expect(groupRow?.group).toBe(true);
    expect(groupRow?.name).toBe('@deepseek-ai/dsh-cua/runtime-group');
    const children = (groupRow?.config ?? []) as Array<Record<string, unknown>>;
    expect(children.map((child) => child.id)).toEqual([
      'cua-provider-registry',
      'cua-macos',
      'cua-windows',
      'frame-forwarding',
      'app-cast',
      'cua-animations',
    ]);
    // info 全部子行以开关为激活条件：关闭时官方组过滤整组
    expect(children.every((child) => (child.inject as string[]).includes('cuaEnabled'))).toBe(true);
    // info provider 行按平台禁用；agentPreset 指向 gui 预设（GUI 会话走 raw cua + 结构化工具面）
    // 本仓已落位 helper 时可注入 helperPath 指向本地原生产物
    const windows = children.find((child) => child.id === 'cua-windows');
    const windowsConfig = windows?.config as Record<string, unknown> | undefined;
    expect(windowsConfig?.agentPreset).toBe('gui');
    expect(windowsConfig?.offerSkill).toBe(true);
    expect(
      windowsConfig?.helperPath === undefined || String(windowsConfig.helperPath).endsWith('dsh-cua-windows.exe'),
    ).toBe(true);
    expect(windows?.disabled).toEqual({ __jsExpr: "process.platform !== 'win32'" });
    const macOS = children.find((child) => child.id === 'cua-macos');
    const macOSConfig = macOS?.config as Record<string, unknown> | undefined;
    expect(macOSConfig?.agentPreset).toBe('gui');
    expect(macOSConfig?.offerSkill).toBe(true);
    expect(macOS?.disabled).toEqual({ __jsExpr: "process.platform !== 'darwin'" });
    // info provider 技能配置不得写入 ui-cua 开关行（四项开关契约保持独立）
    const uiCuaConfig = uiCua?.config as Record<string, unknown> | undefined;
    expect(uiCuaConfig?.offerSkill).toBeUndefined();
  });

  it('追加行位于官方行之后（官方行顺序不变）', () => {
    const lastBase = rows.findIndex((row) => row.id === 'llm-deepseek-account');
    const uiCuaIndex = rows.findIndex((row) => row.id === 'ui-cua');
    expect(lastBase).toBeGreaterThan(-1);
    expect(uiCuaIndex).toBeGreaterThan(lastBase);
  });

  it('agent-preset-registry 启用且缺省预设指向 gui', () => {
    const registry = rows.find((row) => row.id === 'agent-preset-registry');
    expect(registry).toBeDefined();
    // info 显式 false 覆盖官方禁用态（挂载引擎按布尔传递）
    expect(registry?.disabled).toBe(false);
    const config = registry?.config as Record<string, unknown> | undefined;
    expect(config?.default).toBe('gui');
  });

  it('追加 gui 预设行：引用内置 gui-tools 插件', () => {
    const preset = rows.find((row) => row.id === 'preset-gui');
    expect(preset?.name).toBe('@deepseek-ai/dsh-agent-preset');
    const config = preset?.config as Record<string, unknown> | undefined;
    expect(config?.id).toBe('gui');
    const plugins = (config?.plugins ?? []) as Array<Record<string, unknown>>;
    // info 预设子插件：结构化 GUI 工具面（内置 cordis:gui-tools）
    expect(plugins.some((plugin) => plugin.name === 'cordis:gui-tools')).toBe(true);
  });
});
