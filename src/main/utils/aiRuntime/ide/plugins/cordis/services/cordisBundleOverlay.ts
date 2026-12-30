/**
 * cordisBundleOverlay — 官方组合行的宿主 overlay 层（块1b 数据面）。
 *
 * 保持一致官方 profile 组装语义：条目列表 = 各 bundle patch 分层叠加
 * （dsh-base 行 → 下一层 bundle 覆盖 → 用户 patch），后写者按 id 赢。
 * 本模块承载宿主 overlay：声明 IDE 与官方形态的差异——宿主自研等价实现
 * 的行禁用官方行、IDE 特有配置按 id 覆盖官方默认值。
 *
 * 这是数据不是代码：dsh-base 新增/调整行无需改宿主——宿主只维护
 * 「与官方形态不同」的差异集，其余全部按官方数据演进。
 */
import { createRequire } from 'node:module';
import path from 'node:path';

import { aiLogger } from '../../../../../logger';
import {
  readBaseBundlePatchRows,
  readBundlePatchRowsFromFile,
  type CordisBundlePatchRow,
  type CordisJsExprMarker,
} from '../cordisBaseBundlePatch';
import { readHostRowConfig } from '../hostRowConfigStore';
import { resolveCuaHelperPath } from './cuaHelperPaths';
import { resolveDataHome } from './cordisProfileBridge';

/** 按 dsh-sdk-preset 包定位数据源（跨 chunk 一致的解析锚点） */
const requireFromSdkPreset = createRequire(__filename);

/** 仅验收实例启用的严格 CUA 预设开关；普通实例保持 standard 默认值 */
export const CUA_ACCEPTANCE_PRESET_ENV = 'YUNA_CUA_ACCEPTANCE_PRESET';

/** 验收专用预设 ID；不进入普通用户的新会话默认列表 */
const CUA_ACCEPTANCE_PRESET_ID = 'cua-acceptance';

/** 宿主对单个行的覆盖声明（按 id 寻址；config 为整行替换，官方 patch 语义） */
export interface CordisOverlayRow {
  /** 覆盖后的禁用态（布尔；undefined 表示不改） */
  disabled?: boolean;
  /** 覆盖后的配置（undefined 表示不改；给出则整行替换官方 config） */
  config?: Record<string, unknown>;
}

/** 宿主 overlay：按行 id 寻址的覆盖表 */
export type CordisBundleOverlay = Record<string, CordisOverlayRow>;

/**
 * 构造宿主 overlay（惰性求值：路径等运行时量在调用时计算）
 *
 * 差异集分三类：
 *   1. 宿主自研等价实现覆盖官方行（approval/userQuestions/workingDirectory/
 *      jobs/commands/skills 等服务键由宿主适配器提供，官方行禁用避免重复注册）
 *   2. IDE 特有配置覆盖官方默认（credentials 落盘路径、system-prompt 不注入
 *      官方身份段、shell-env/attachment 的 dshHome 等）
 *   3. 不适配 IDE 形态的官方行（外部遥测、LLM 会话标题、插件管理器官方页等）
 */
function buildHostOverlay(): CordisBundleOverlay {
  const dataHome = resolveDataHome();
  return {
    // ── 1. 宿主自研等价实现：官方行禁用（重复 provide 服务键会冲突） ──
    // info plugin-manager 由 PluginManagerService 承担；hmr 热重组合由 cordisHostComposition 承担
    'plugin-manager': { disabled: true },
    'hmr': { disabled: true },
    // info jobs 采用官方 LocalJobRegistry，后续绑定 tool-jobs 控制器
    'user-questions': { disabled: true },
    'working-directory': { disabled: true },
    // info approval/userQuestions/workingDirectory/jobs/commands/skills 等服务键在
    //      bundle 模式由宿主适配器或官方行（commands/skills）提供，禁用的仅为宿主自研等价实现
    'approval': { disabled: true },
    'permission': { disabled: true },
    // info skill 官方行启用：官方 SkillRegistry 提供 preset 子行（skill-filesystem / tool-skill）
    //      消费的完整契约（snapshot → { skills, complete } 等）；根面 skill-filesystem/tool-skill
    //      仍禁用（宿主主会话不自动挂官方技能提供者/技能加载工具）
    'skill-filesystem': { disabled: true },
    'tool-skill': { disabled: true },
    // info commands 官方行启用：官方 CommandRuntime 按 scope 分层注册
    //      （根面 global 层 / preset 子行 scope 层就近遮蔽），自建扁平表替代之
    'config-editor': { disabled: true },
    // ── 2. IDE 特有配置覆盖 ──
    // info 启用官方 agent preset 注册表：桌面控制与外部 preset（如 dsh-orb）依赖
    //      ctx.agentPresets 与 preset 子行装配；主会话缺省仍取 standard
    'agent-preset-registry': { disabled: false, config: { default: 'standard' } },
    'system-prompt': {
      config: {
        // info 宿主身份与运行时上下文由 IDE 自有体系提供（与官方 desktop persona 不同）
        includeHarnessIdentity: false,
        includeRuntimeContext: false,
        personaPrefix: '',
      },
    },    'shell-env': { config: { dshHome: process.cwd() } },
    'attachment-local': { config: { dshHome: process.cwd() } },
    'credentials': {
      config: {
        path: path.join(dataHome, 'dsh-credentials', '.credentials.yaml'),
        dshHome: dataHome,
        watch: true,
      },
    },
    // ── 3. 不适配 IDE 形态：保守禁用（后续按需启用） ──
    'session-title': { disabled: true },
    'session-title-llm': { disabled: true },
    'otel': { disabled: true },
    'session-telemetry-otel': { disabled: true },
    // info 官沙箱族仅启用策略与本地 provider：沙箱策略与进程沙箱供 PTC 程序运行时与 fs-sandbox 使用；
    // info bash-sandbox/pwsh-sandbox 仍禁用（IDE 用 dsh-bash/pwsh-local 宿主直挂，保持既有 shell 行为）
    'bash-sandbox': { disabled: true },
    'pwsh-sandbox': { disabled: true },
    // info 工具面（tool-* 注册进 tools 注册表）：IDE 自有工具面，且官方 web 形态把工具面归 agent preset；无 preset 时禁用
    'tool-bash': { disabled: true },
    'tool-pwsh': { disabled: true },
    // info tool-jobs 提供官方任务读取/等待/取消工具，并与官方 jobs 注册表共用生命周期
    'tool-fs': { disabled: true },
    'tool-fs-search': { disabled: true },
    'tool-goal': { disabled: true },
    'tool-todo': { disabled: true },
    'tool-web': { disabled: true },
    'tool-subagent': { disabled: true },
    'tool-subagent-fork': { disabled: true },
    'tool-subagent-control': { disabled: true },
    'command-goal': { disabled: true },
    'plan-mode': { disabled: true },
    // info 官方 web 注册表服务行保留启用：第三方插件经 ctx.web.registerSearchProvider/registerFetchProvider
    //      注册自己的网络能力并注入 ['web']；默认 DeepSeek/HTTP provider 与 tool-web 工具面仍禁用
    'web-search-deepseek': { disabled: true },
    'web-deepseek-api': { disabled: true },
    'web-fetch-http': { disabled: true },
  };
}

/**
 * 构造宿主新增行（官方 base 数据里没有、由宿主按官方组合语义追加的行）
 *
 * 桌面控制（CUA）整组来自官方 web-app 层的组合数据：宿主把该层翻译为行数据，
 * 使客户端 UI、原生 provider、帧转发、窗口预览、操作动画全部走官方实现。
 *
 * 关键语义：
 *   - `ui-cua` 只提供开关与偏好（`cuaEnabled` 等），默认开启时其 reflect 检查
 *     让 `cuaEnabled` 视为未提供；
 *   - `cua-runtime` 是官方组行（`group: true` + 子行数组），子行 `inject: [cuaEnabled]`
 *     由官方 `ComputerUseGroup` 在关闭态整体过滤——关闭时零行挂载；
 *   - provider 行按平台禁用；保留 program 运行时（`agentPreset: 'ptc'`）。新版工具面按预设
 *     显式挂载 `dsh-tool-cua`：standard 预设使用 `cua_run_code`，自定义 gui 预设使用 raw `cua`。
 *
 * @returns 追加行数组（顺序：开关行在前，组行在后）
 */
function buildHostExtraRows(): CordisBundlePatchRow[] {
  // info 宿主行配置：ui-cua 开关与偏好由设置面板持久化后合并入行配置（缺省值见 hostRowConfigStore）
  const uiCuaConfig = readHostRowConfig('ui-cua') ?? {
    enabled: true,
    blockSystemInput: false,
    blockPreview: false,
    blockAnimations: false,
  };
  // info 打包态 provider helper 路径（指向 process.resourcesPath/binaries 下的原生产物）
  const cuaHelperPath = resolveCuaHelperPath();
  // info 统一截图目标：固定长边 2000 与 768KiB 字节上限，不依赖模型路由声明图片输入
  const cuaScreenshotTarget = { longEdge: 2000, maxBytes: 786_432 };
  // info 仅保留 program 运行时；预设选择已由 tool-cua 子行承担，自定义字符串会触发官方迁移告警
  const cuaAgentPreset = { agentPreset: 'ptc' };
  // info 平台匹配时注入 helperPath 配置，开发态保持官方默认解析；
  // info provider 开启 computer-use 运行时技能，使模型技能索引包含完整操作规范
  // info 系统键鼠授权只由「允许请求使用系统鼠标和键盘」开关（ui-cua.blockSystemInput）控制：
  //      开启后直接放行，不再走官方每会话一次的手动审批
  const macosHelperConfig = {
    config: {
      ...cuaAgentPreset,
      offerSkill: true,
      screenshotTarget: cuaScreenshotTarget,
      requireSystemInputApproval: false,
      ...(cuaHelperPath !== undefined && process.platform === 'darwin' ? { helperPath: cuaHelperPath } : {}),
    },
  };
  const windowsHelperConfig = {
    config: {
      ...cuaAgentPreset,
      offerSkill: true,
      screenshotTarget: cuaScreenshotTarget,
      // Default broad Windows trees include deep rich-document/Chromium subtrees; keep the default read
      // responsive and let the model raise the limits explicitly for a specific window.
      maxElements: 500,
      maxDepth: 15,
      requireSystemInputApproval: false,
      ...(cuaHelperPath !== undefined && process.platform === 'win32' ? { helperPath: cuaHelperPath } : {}),
    },
  };
  const rows: CordisBundlePatchRow[] = [
    {
      id: 'ui-cua',
      name: '@deepseek-ai/dsh-cua',
      config: uiCuaConfig,
      disabled: { __jsExpr: "process.platform !== 'darwin' && process.platform !== 'win32'" },
    },
    {
      // info 官方插件清单服务：渲染层 cua 面板读取已启用原生 provider（readNativePlatforms 消费）
      id: 'plugin-inventory',
      name: '@deepseek-ai/dsh-host-plugin-inventory',
    },
    {
      // info 官方共享纹理桥：client 半侧把 preload 暴露的 dshDesktop.textures 提供为 ctx.sharedTexture
      //      （frame-forwarding / window preview 依赖；无纹理桥时 client 不提供服务，消费方自行降级）
      id: 'shared-texture',
      name: '@deepseek-ai/dsh-shared-texture',
    },
    {
      id: 'cua-runtime',
      name: '@deepseek-ai/dsh-cua/runtime-group',
      group: true,
      config: [
        {
          id: 'cua-provider-registry',
          name: '@deepseek-ai/dsh-computer-use',
          inject: ['cuaEnabled'],
        },
        {
          id: 'cua-macos',
          name: '@deepseek-ai/dsh-cua-macos',
          inject: ['cuaEnabled'],
          disabled: { __jsExpr: "process.platform !== 'darwin'" },
          ...macosHelperConfig,
        },
        {
          id: 'cua-windows',
          name: '@deepseek-ai/dsh-cua-windows',
          inject: ['cuaEnabled'],
          disabled: { __jsExpr: "process.platform !== 'win32'" },
          ...windowsHelperConfig,
        },
        {
          // info 批量 UI 流程工具：仅 Windows 程序模式有 cua_run_code；关闭 CUA 时随组卸载
          id: 'cua-flow',
          name: 'cordis:cua-flow',
          inject: ['cuaEnabled'],
          disabled: { __jsExpr: "process.platform !== 'win32'" },
        },
        {
          id: 'frame-forwarding',
          name: '@deepseek-ai/dsh-frame-forwarding',
          inject: ['cuaEnabled'],
        },
        {
          id: 'app-cast',
          name: '@deepseek-ai/dsh-app-cast',
          inject: ['cuaEnabled'],
        },
        {
          id: 'cua-animations',
          name: '@deepseek-ai/dsh-cua-animations',
          inject: ['cuaEnabled'],
        },
      ],
    },
    {
      // info 官方 ui-theme 行（宿主自有模块承载，官方 dsh-client-locale 相同模式）：
      //      settings 文档 ui-theme ns（preference: light/dark/system），
      //      dsh-orb watchAppearance 消费后同步 helper nativeTheme.themeSource，
      //      dsh 辅助窗口深浅色跟随 IDE 设置（原生 select 弹层配色随之正确）
      id: 'ui-theme',
      name: '@deepseek-ai/dsh-client-ui-theme',
      config: { preference: 'system' },
    },
    {
      // info 官方模型设置客户端行：插件任务模型设置依赖的客户端模块由宿主装载
      id: 'ui-settings-models',
      name: '@deepseek-ai/dsh-client-ui-settings-models',
    },
    {
      // info GUI 预设声明：preset 子插件只有内置结构化 GUI 工具面（cordis:gui-tools，
      //      loader.builtins 注册），preset scope 内注册不发布根域服务
      id: 'preset-gui',
      name: '@deepseek-ai/dsh-agent-preset',
      config: {
        id: 'gui',
        order: 5,
        plugins: [
          {
            id: 'gui-tools',
            name: 'cordis:gui-tools',
          },
          {
            // info GUI 子代理继续使用原始 cua；标准/智能体预设由官方预设自己的 tool-cua 配置承担
            id: 'tool-cua',
            name: '@deepseek-ai/dsh-tool-cua',
            config: { exposedTool: 'cua' },
          },
        ],
      },
    },
  ];
  // info 只在显式验收实例中注册：仅暴露原始结构化 cua，不提供任意 Node 代码、终端或文件写入工具
  if (process.env[CUA_ACCEPTANCE_PRESET_ENV] === '1') {
    rows.push({
      id: 'preset-cua-acceptance',
      name: '@deepseek-ai/dsh-agent-preset',
      config: {
        id: CUA_ACCEPTANCE_PRESET_ID,
        order: 6,
        availability: 'hidden',
        plugins: [
          {
            id: 'persona',
            name: '@deepseek-ai/dsh-persona',
            config: { prefix: 'You are a coding agent powered by the {{model}} model.' },
          },
          { id: 'progress-updates', name: '@deepseek-ai/dsh-progress-updates' },
          {
            id: 'agent-instructions',
            name: '@deepseek-ai/dsh-agent-instructions',
            config: { maxBytes: 65536 },
          },
          { id: 'time-context', name: '@deepseek-ai/dsh-time-context' },
          {
            id: 'tool-cua',
            name: '@deepseek-ai/dsh-tool-cua',
            config: { exposedTool: 'cua' },
          },
          { id: 'tool-skill', name: '@deepseek-ai/dsh-tool-skill' },
          {
            id: 'compaction',
            name: 'cordis:group',
            group: true,
            isolate: { compaction: true, toolResultPruner: true },
            config: [
              { id: 'compaction-basic', name: '@deepseek-ai/dsh-compaction-basic' },
              { id: 'command-compact', name: '@deepseek-ai/dsh-command-compact' },
              {
                id: 'tool-result-pruner',
                name: '@deepseek-ai/dsh-compaction-tool-result-pruner',
                config: { thresholdChars: 8192, headChars: 4096, tailChars: 1024 },
              },
            ],
          },
        ],
      },
    });
  }
  return rows;
}

/**
 * 读取官方 dsh-sdk-preset 的 standard preset 行（3A：宿主嵌入官方完整 standard preset）
 *
 * 只取 `presets/standard.patch.yml`（官方包根 cordis.patch.yml 的 host-plane 差异
 * 已由宿主 overlay 承载；chat/ptc/minimal preset 与 presets/cordis.patch.yml 按宿主
 * 决策不嵌入）。行内组行 config（子行数组）含 `!!js` 表达式标记（`__jsExpr` 形态），
 * Loader 原生支持该形态（disabled 求值）。
 *
 * @returns preset-standard 组合行；数据源缺失时空集（不阻断启动）
 */
function readStandardPresetRows(): CordisBundlePatchRow[] {
  let pkgDir: string;
  try {
    pkgDir = path.dirname(requireFromSdkPreset.resolve('@deepseek-ai/dsh-sdk-preset/package.json'));
  } catch (error) {
    aiLogger.warn(
      `[cordis] dsh-sdk-preset 数据源不可解析（preset-standard 回落空集）: ${error instanceof Error ? error.message : String(error)}`,
    );
    return [];
  }
  try {
    const standardPath = path.join(pkgDir, 'presets', 'standard.patch.yml');
    const rows = readBundlePatchRowsFromFile(standardPath);
    if (rows.length === 0) {
      aiLogger.warn(`[cordis] dsh-sdk-preset standard patch 缺行（preset-standard 回落空集）: ${standardPath}`);
    }
    return rows;
  } catch (error) {
    aiLogger.warn(
      `[cordis] dsh-sdk-preset standard patch 解析失败（preset-standard 回落空集）: ${error instanceof Error ? error.message : String(error)}`,
    );
    return [];
  }
}

/**
 * preset 子行宿主禁用决策表（id → 禁用态；宿主工具面/服务面差异集中于此）
 *
 * - `tool-plugin-manager`：宿主无 profile plugin 生态，官方表达式在宿主可能误放行
 * - `tool-plugin-market`：官方即布尔禁用
 * - `tool-web`：宿主 web 检索/抓取能力由自有工具面提供，官方 web 家族整组禁用
 *   （`web` 服务行不挂载，preset 子行 tool-web 等不到服务会永久 broken）
 * - `tool-cordis`：cordisInspect 服务由官方 client-runner 提供，宿主环境不存在
 */
const PRESET_CHILD_HOST_DISABLED: Record<string, boolean> = {
  'tool-plugin-manager': true,
  'tool-plugin-market': true,
  'tool-web': true,
  'tool-cordis': true,
};

/**
 * 对 agent-preset 组合行 config（preset 声明对象）内的 plugins 子行应用宿主差异
 *
 * 同时适用于宿主 compose 的 official standard preset 与用户插件 patch 声明的
 * preset 行（官方 by-id 覆盖语义的宿主等价）；不在决策表内的子行原样透传
 * （官方语义，含 `!!js` 表达式）。
 *
 * @param row preset 组合行
 * @returns 应用宿主差异后的组合行
 */
export function applyPresetRowHostDiffs(row: CordisBundlePatchRow): CordisBundlePatchRow {
  if (row.name !== '@deepseek-ai/dsh-agent-preset') {
    return row;
  }
  const preset = row.config as { plugins?: CordisBundlePatchRow[] } | undefined;
  if (!preset || !Array.isArray(preset.plugins)) {
    return row;
  }
  const config = structuredClone(preset) as { plugins: CordisBundlePatchRow[] };
  for (const child of config.plugins) {
    if (child.id in PRESET_CHILD_HOST_DISABLED) {
      child.disabled = PRESET_CHILD_HOST_DISABLED[child.id];
    }
  }
  return { ...row, config };
}

/**
 * 组装完整有序组合行：官方 dsh-base 行 + 宿主 overlay 覴盖 + 宿主新增行 + preset-standard。
 *
 * 语义保持一致官方 patch 分层：overlay 按 id 定位行，`config` 整行替换，
 * `disabled` 覆盖布尔禁用态；`!!js` 表达式禁用态原样透传（求值归 Loader）。
 *
 * @returns 组合后的行数组（保留官方顺序；布尔禁用行剔除）
 */
export function composeBundleRows(): CordisBundlePatchRow[] {
  const overlay = buildHostOverlay();
  const rows: CordisBundlePatchRow[] = [];
  for (const row of readBaseBundlePatchRows()) {
    const patch = overlay[row.id];
    if (patch) {
      aiLogger.info(`[cordis] bundle row "${row.id}" overlay applied (host差异集)`);
    }
    const disabled = patch?.disabled ?? row.disabled;
    // info 布尔禁用行在组装期剔除（数据每次启动重算，等价官方「禁用不删行」语义）
    if (disabled === true) {
      continue;
    }
    rows.push({
      id: row.id,
      name: row.name,
      ...(patch?.config !== undefined ? { config: structuredClone(patch.config) } : row.config !== undefined ? { config: row.config } : {}),
      ...(disabled !== undefined ? { disabled } : {}),
      ...(row.group !== undefined ? { group: row.group } : {}),
      ...(row.inject !== undefined ? { inject: row.inject } : {}),
      ...(row.isolate !== undefined ? { isolate: row.isolate } : {}),
    });
  }
  // info 官方 standard preset 组行插入在宿主新增行之前（官方组合序：preset 声明先于 host 行）
  const presetRows = readStandardPresetRows();
  if (presetRows.length > 0) {
    rows.push(...presetRows.map((row) => applyPresetRowHostDiffs(row)));
  }
  rows.push(...buildHostExtraRows());
  return rows;
}

/**
 * 判断行是否为表达式禁用态（挂载引擎需要把标记透传给 Loader）
 *
 * @param row 组合行
 * @returns 表达式标记；非表达式禁用时 undefined
 */
export function readRowDisabledExpr(row: CordisBundlePatchRow): CordisJsExprMarker | undefined {
  return row.disabled !== undefined && typeof row.disabled === 'object' ? row.disabled : undefined;
}
