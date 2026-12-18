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
import path from 'node:path';

import { aiLogger } from '../../../../../logger';
import {
  readBaseBundlePatchRows,
  type CordisBundlePatchRow,
  type CordisJsExprMarker,
} from '../cordisBaseBundlePatch';
import { readHostRowConfig } from '../hostRowConfigStore';
import { resolveCuaHelperPath } from './cuaHelperPaths';
import { resolveDataHome } from './cordisProfileBridge';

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
    'plugin-manager': { disabled: true },
    'hmr': { disabled: true },
    'jobs': { disabled: true },
    'user-questions': { disabled: true },
    'working-directory': { disabled: true },
    'approval': { disabled: true },
    'permission': { disabled: true },
    'skill': { disabled: true },
    'skill-filesystem': { disabled: true },
    'tool-skill': { disabled: true },
    'commands': { disabled: true },
    'config-editor': { disabled: true },
    // ── 2. IDE 特有配置覆盖 ──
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
    'tool-jobs': { disabled: true },
    'tool-fs': { disabled: true },
    'tool-fs-search': { disabled: true },
    'tool-goal': { disabled: true },
    'tool-todo': { disabled: true },
    'tool-web': { disabled: true },
    'tool-subagent': { disabled: true },
    'tool-subagent-fork': { disabled: true },
    'tool-subagent-control': { disabled: true },
    'tool-workflow': { disabled: true },
    'workflow-ptc': { disabled: true },
    'command-goal': { disabled: true },
    'plan-mode': { disabled: true },
    // info 官方 web 搜索族：网络检索能力，暂不启用
    'web': { disabled: true },
    'web-search-deepseek': { disabled: true },
    'web-deepseek-api': { disabled: true },
    'web-fetch-http': { disabled: true },
    // info 预设注册表启用：GUI 自动化会话按需挂载 gui 预设（结构化 GUI 工具面），
    //      缺省值满足注册表 Config 必填要求；主会话与其余子代理不挂预设（程序模式 cua_run_code 可用）
    'agent-preset-registry': { disabled: false, config: { default: 'gui' } },
  };
}

/**
 * 构造宿主新增行（官方 base 数据里没有、由宿主按官方组合语义追加的行）
 *
 * 桌面控制（CUA）整组来自官方 web-app 层的组合数据：宿主把该层翻译为行数据，
 * 使客户端 UI、原生 provider、帧转发、窗口预览、操作动画全部走官方实现。
 *
 * 关键语义：
 *   - `ui-cua` 只提供开关与偏好（`cuaEnabled` 等），默认关闭时其 reflect 检查
 *     让 `cuaEnabled` 视为未提供；
 *   - `cua-runtime` 是官方组行（`group: true` + 子行数组），子行 `inject: [cuaEnabled]`
 *     由官方 `ComputerUseGroup` 在关闭态整体过滤——关闭时零行挂载；
 *   - provider 行按平台禁用；默认 `agentPreset`（`'ptc'`）且宿主不启用
 *     `agent-preset-registry`，官方 provider 对每个已注册 agent 走 program 模式
 *     （仅暴露 `cua_run_code`，raw `cua` 作为 program 内绑定）。
 *
 * @returns 追加行数组（顺序：开关行在前，组行在后）
 */
function buildHostExtraRows(): CordisBundlePatchRow[] {
  // info 宿主行配置：ui-cua 开关与偏好由设置面板持久化后合并入行配置（缺省值见 hostRowConfigStore）
  const uiCuaConfig = readHostRowConfig('ui-cua') ?? {
    enabled: false,
    blockSystemInput: true,
    blockPreview: false,
    blockAnimations: false,
  };
  // info 打包态 provider helper 路径（指向 process.resourcesPath/binaries 下的原生产物）
  const cuaHelperPath = resolveCuaHelperPath();
  // info 统一截图目标：固定长边 2000 与 768KiB 字节上限，不依赖模型路由声明图片输入
  const cuaScreenshotTarget = { longEdge: 2000, maxBytes: 786_432 };
  // info GUI 预设标记：preset 绑定会话以 raw 模式注册 cua（结构化 gui_* 工具面经预设子插件挂载）
  const guiAgentPreset = { agentPreset: 'gui' };
  // info 平台匹配时注入 helperPath 配置，开发态保持官方默认解析；
  // info provider 开启 computer-use 运行时技能，使模型技能索引包含完整操作规范
  const macosHelperConfig = {
    config: {
      ...guiAgentPreset,
      offerSkill: true,
      screenshotTarget: cuaScreenshotTarget,
      ...(cuaHelperPath !== undefined && process.platform === 'darwin' ? { helperPath: cuaHelperPath } : {}),
    },
  };
  const windowsHelperConfig = {
    config: {
      ...guiAgentPreset,
      offerSkill: true,
      screenshotTarget: cuaScreenshotTarget,
      ...(cuaHelperPath !== undefined && process.platform === 'win32' ? { helperPath: cuaHelperPath } : {}),
    },
  };
  return [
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
        ],
      },
    },
  ];
}

/**
 * 组装完整有序组合行：官方 dsh-base 行 + 宿主 overlay 覆盖 + 宿主新增行。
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
