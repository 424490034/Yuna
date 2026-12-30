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
import {
  applyPresetRowHostDiffs,
  composeBundleRows,
  CUA_ACCEPTANCE_PRESET_ENV,
  readRowDisabledExpr,
} from '../cordisBundleOverlay';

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

  it('官方 web 注册表服务行启用，默认 provider 与工具行保持禁用', () => {
    const ids = new Set(rows.map((row) => row.id));
    expect(ids.has('web')).toBe(true);
    expect(rows.find((row) => row.id === 'web')?.name).toBe('@deepseek-ai/dsh-web');
    expect(ids.has('web-search-deepseek')).toBe(false);
    expect(ids.has('web-deepseek-api')).toBe(false);
    expect(ids.has('web-fetch-http')).toBe(false);
    expect(ids.has('tool-web')).toBe(false);
  });

  it('宿主等价实现覆盖的行被禁用（如 approval / jobs）；commands/skills 官方行启用', () => {
    const ids = new Set(rows.map((row) => row.id));
    expect(ids.has('approval')).toBe(false);
    // info 新版组合默认启用官方 tasks 注册表，由 jobs-local 行直接提供 ctx.jobs
    expect(rows.find((row) => row.id === 'jobs')?.name).toBe('@deepseek-ai/dsh-jobs-local');
    expect(rows.find((row) => row.id === 'jobs')?.disabled).not.toBe(true);
    // info commands 交官方 CommandRuntime（scope 分层遮蔽），宿主不再禁用官方行
    expect(ids.has('commands')).toBe(true);
    // info skills 交官方 SkillRegistry（preset 子行消费官方 snapshot 契约），根面 filesystem/tool 行仍禁用
    expect(ids.has('skill')).toBe(true);
    expect(ids.has('skill-filesystem')).toBe(false);
    expect(ids.has('tool-skill')).toBe(false);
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

  it('agent-preset-registry 行启用且默认 preset 为 standard', () => {
    const row = rows.find((entry) => entry.id === 'agent-preset-registry');
    expect(row).toBeDefined();
    expect(row?.disabled === undefined || row?.disabled === false).toBe(true);
    expect(row?.config).toEqual({ default: 'standard' });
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
      'cua-flow',
      'frame-forwarding',
      'app-cast',
      'cua-animations',
    ]);
    // info 全部子行以开关为激活条件：关闭时官方组过滤整组
    expect(children.every((child) => (child.inject as string[]).includes('cuaEnabled'))).toBe(true);
    // info provider 行按平台禁用；agentPreset 只保留 program 运行时，预设工具由 tool-cua 挂载
    // 本仓已落位 helper 时可注入 helperPath 指向本地原生产物
    const windows = children.find((child) => child.id === 'cua-windows');
    const windowsConfig = windows?.config as Record<string, unknown> | undefined;
    expect(windowsConfig?.agentPreset).toBe('ptc');
    expect(windowsConfig?.offerSkill).toBe(true);
    expect(windowsConfig?.maxElements).toBe(500);
    expect(windowsConfig?.maxDepth).toBe(15);
    // info 系统键鼠免每会话审批：授权只由「允许请求使用系统鼠标和键盘」开关控制
    expect(windowsConfig?.requireSystemInputApproval).toBe(false);
    expect(
      windowsConfig?.helperPath === undefined || String(windowsConfig.helperPath).endsWith('dsh-cua-windows.exe'),
    ).toBe(true);
    expect(windows?.disabled).toEqual({ __jsExpr: "process.platform !== 'win32'" });
    // info 批量流程工具只在 Windows 启用，并随 CUA 开关整组过滤
    const cuaFlow = children.find((child) => child.id === 'cua-flow');
    expect(cuaFlow?.name).toBe('cordis:cua-flow');
    expect(cuaFlow?.disabled).toEqual({ __jsExpr: "process.platform !== 'win32'" });
    const macOS = children.find((child) => child.id === 'cua-macos');
    const macOSConfig = macOS?.config as Record<string, unknown> | undefined;
    expect(macOSConfig?.agentPreset).toBe('ptc');
    expect(macOSConfig?.offerSkill).toBe(true);
    // info 系统键鼠免每会话审批：授权只由「允许请求使用系统鼠标和键盘」开关控制
    expect(macOSConfig?.requireSystemInputApproval).toBe(false);
    expect(macOS?.disabled).toEqual({ __jsExpr: "process.platform !== 'darwin'" });
    // info provider 技能配置不得写入 ui-cua 开关行（四项开关契约保持独立）
    const uiCuaConfig = uiCua?.config as Record<string, unknown> | undefined;
    expect(uiCuaConfig?.offerSkill).toBeUndefined();
    // info 默认启用 CUA，同时系统键鼠免逐会话审批
    expect(uiCuaConfig?.enabled).toBe(true);
    expect(uiCuaConfig?.blockSystemInput).toBe(false);
  });

  it('追加行位于官方行之后（官方行顺序不变）', () => {
    const lastBase = rows.findIndex((row) => row.id === 'llm-deepseek-account');
    const uiCuaIndex = rows.findIndex((row) => row.id === 'ui-cua');
    expect(lastBase).toBeGreaterThan(-1);
    expect(uiCuaIndex).toBeGreaterThan(lastBase);
  });

  it('宿主追加模型设置客户端行，官方 auxiliary-model 行保持存在', () => {
    const settingsModels = rows.find((row) => row.id === 'ui-settings-models');
    expect(settingsModels?.name).toBe('@deepseek-ai/dsh-client-ui-settings-models');
    // info 官方 base 行已包含辅助模型服务与槽位，无需宿主重复追加
    expect(rows.find((row) => row.id === 'auxiliary-model')?.name).toBe('@deepseek-ai/dsh-auxiliary-model');
    expect(rows.some((row) => row.id === 'auxiliary-model-session-title')).toBe(true);
  });


  it('官方 commands 行存活（gap 2：官方 CommandRuntime 接管注册面）', () => {
    const row = rows.find((entry) => entry.id === 'commands');
    expect(row?.name).toBe('@deepseek-ai/dsh-commands');
    expect(row?.disabled).toBeUndefined();
  });

  it('preset-standard 组行嵌入（gap 3：官方完整 standard preset）', () => {
    const row = rows.find((entry) => entry.id === 'preset-standard');
    expect(row?.name).toBe('@deepseek-ai/dsh-agent-preset');
    expect(row?.group).toBeUndefined();
    // info 组行 config[0] 是 preset 声明（id: standard + plugins 子行数组）
    const preset = row?.config as {
      id?: string;
      order?: number;
      plugins?: Array<{ id?: string; disabled?: unknown; isolate?: unknown; config?: unknown }>;
    };
    expect(preset?.id).toBe('standard');
    expect(preset?.order).toBe(3);
    const plugins = preset?.plugins ?? [];
    // info 宿主差异子行：plugin-manager/market 恒禁用（宿主无 profile 生态）；
    //      tool-web/tool-cordis 恒禁用（web 能力归宿主自有工具面；cordisInspect 归 client-runner）
    const pluginManager = plugins.find((child) => child.id === 'tool-plugin-manager');
    const pluginMarket = plugins.find((child) => child.id === 'tool-plugin-market');
    expect(pluginManager?.disabled).toBe(true);
    expect(pluginMarket?.disabled).toBe(true);
    const toolWeb = plugins.find((child) => child.id === 'tool-web');
    const toolCordis = plugins.find((child) => child.id === 'tool-cordis');
    expect(toolWeb?.disabled).toBe(true);
    expect(toolCordis?.disabled).toBe(true);
    // info 官方语义子行原样保留：平台表达式禁用（求值归 Loader）与组行结构
    const toolBash = plugins.find((child) => child.id === 'tool-bash');
    expect(toolBash?.disabled).toEqual({ __jsExpr: "process.platform === 'win32'" });
    const compaction = plugins.find((child) => child.id === 'compaction');
    expect(compaction?.isolate).toEqual({ compaction: true, toolResultPruner: true });
    const compactionChildren = (compaction?.config ?? []) as Array<{ id?: string }>;
    expect(compactionChildren.map((child) => child.id)).toEqual([
      'compaction-basic',
      'command-compact',
      'tool-result-pruner',
    ]);
    // info planning 组保持官方 isolate：planMode
    const planning = plugins.find((child) => child.id === 'planning');
    expect(planning?.isolate).toEqual({ planMode: true });
  });

  it('工具面按预设挂载 tool-cua（standard 程序模式、gui 原始模式）', () => {
    const standardRow = rows.find((entry) => entry.id === 'preset-standard');
    const standardPreset = standardRow?.config as {
      plugins?: Array<{ id?: string; config?: { exposedTool?: string } }>;
    };
    const standardToolCua = standardPreset.plugins?.find((child) => child.id === 'tool-cua');
    expect(standardToolCua?.config?.exposedTool).toBe('cua_run_code');

    const guiRow = rows.find((entry) => entry.id === 'preset-gui');
    const guiPreset = guiRow?.config as {
      plugins?: Array<{ id?: string; name?: string; config?: { exposedTool?: string } }>;
    };
    const guiToolCua = guiPreset.plugins?.find((child) => child.id === 'tool-cua');
    expect(guiToolCua?.name).toBe('@deepseek-ai/dsh-tool-cua');
    expect(guiToolCua?.config?.exposedTool).toBe('cua');
  });

  it('preset 组合行宿主差异（插件声明 preset 同样过决策表）', () => {
    // info 非 preset 行原样透传
    const plainRow: CordisBundlePatchRow = { id: 'plain', name: './lib/plain.cjs' };
    expect(applyPresetRowHostDiffs(plainRow)).toBe(plainRow);
    // info 插件声明的 preset 行：tool-web/tool-cordis 子行被决策表禁用，其余透传
    const pluginPresetRow: CordisBundlePatchRow = {
      id: 'preset-fixture',
      name: '@deepseek-ai/dsh-agent-preset',
      config: {
        id: 'fixture',
        order: 9,
        plugins: [
          { id: 'tool-web', name: '@deepseek-ai/dsh-tool-web' },
          { id: 'tool-cordis', name: '@deepseek-ai/dsh-tool-cordis' },
          { id: 'tool-fs', name: '@deepseek-ai/dsh-tool-fs' },
          { id: 'custom', name: './lib/custom.cjs' },
        ],
      },
    };
    const patched = applyPresetRowHostDiffs(pluginPresetRow) as unknown as {
      config: { plugins: Array<{ id: string; disabled?: unknown }> };
    };
    const children = patched.config.plugins;
    expect(children.find((child) => child.id === 'tool-web')?.disabled).toBe(true);
    expect(children.find((child) => child.id === 'tool-cordis')?.disabled).toBe(true);
    expect(children.find((child) => child.id === 'tool-fs')?.disabled).toBeUndefined();
    expect(children.find((child) => child.id === 'custom')?.disabled).toBeUndefined();
    // info 源行不被原地修改（structuredClone 隔离）
    const source = pluginPresetRow.config as { plugins: Array<{ id: string; disabled?: unknown }> };
    expect(source.plugins.find((child) => child.id === 'tool-web')?.disabled).toBeUndefined();
  });

  it('preset-standard 位于宿主新增行之前（官方组合序：preset 声明先于 host 行）', () => {
    const presetIndex = rows.findIndex((row) => row.id === 'preset-standard');
    const uiCuaIndex = rows.findIndex((row) => row.id === 'ui-cua');
    expect(presetIndex).toBeGreaterThan(-1);
    expect(uiCuaIndex).toBeGreaterThan(presetIndex);
  });

  it('agent-preset-registry 启用且主会话缺省保持 standard', () => {
    const registry = rows.find((row) => row.id === 'agent-preset-registry');
    expect(registry).toBeDefined();
    // info 显式 false 覆盖官方禁用态（挂载引擎按布尔传递）
    expect(registry?.disabled).toBe(false);
    expect(registry?.config).toEqual({ default: 'standard' });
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

describe('CUA 验收专用预设', () => {
  const original = process.env[CUA_ACCEPTANCE_PRESET_ENV];

  afterEach(() => {
    if (original === undefined) {
      delete process.env[CUA_ACCEPTANCE_PRESET_ENV];
    } else {
      process.env[CUA_ACCEPTANCE_PRESET_ENV] = original;
    }
  });

  it('普通实例不注册验收预设，主会话默认仍为 standard', () => {
    delete process.env[CUA_ACCEPTANCE_PRESET_ENV];
    const rows = composeBundleRows();
    expect(rows.some((row) => row.id === 'preset-cua-acceptance')).toBe(false);
    expect(rows.find((row) => row.id === 'agent-preset-registry')?.config).toEqual({ default: 'standard' });
  });

  it('验收实例只新增验收预设，不改变其它组合行与主会话默认值', () => {
    delete process.env[CUA_ACCEPTANCE_PRESET_ENV];
    const baseline = composeBundleRows();
    process.env[CUA_ACCEPTANCE_PRESET_ENV] = '1';
    const rows = composeBundleRows();
    const acceptance = rows.find((row) => row.id === 'preset-cua-acceptance');
    expect(acceptance?.name).toBe('@deepseek-ai/dsh-agent-preset');
    expect(rows.find((row) => row.id === 'agent-preset-registry')?.config).toEqual({ default: 'standard' });

    const config = acceptance?.config as {
      id?: string;
      availability?: string;
      plugins?: Array<{ id?: string; name?: string; config?: { exposedTool?: string } }>;
    };
    expect(config.id).toBe('cua-acceptance');
    expect(config.availability).toBe('hidden');
    const plugins = config.plugins ?? [];
    // info 仅允许真实 CUA 工具、只读 skill 加载器与提示/压缩类无工具插件，严禁 Node/Shell 和文件工具混入预设
    expect(plugins.filter((plugin) => plugin.name?.includes('dsh-tool-')).map((plugin) => plugin.id)).toEqual(['tool-cua', 'tool-skill']);
    expect(plugins.find((plugin) => plugin.id === 'tool-cua')?.config).toEqual({ exposedTool: 'cua' });
    expect(plugins.find((plugin) => plugin.id === 'tool-skill')?.name).toBe('@deepseek-ai/dsh-tool-skill');
    expect(plugins.some((plugin) => plugin.id === 'tool-fs' || plugin.id === 'tool-bash' || plugin.id === 'tool-pwsh')).toBe(false);

    const normalized = rows.filter((row) => row.id !== 'preset-cua-acceptance');
    expect(normalized).toEqual(baseline);
  });
});
