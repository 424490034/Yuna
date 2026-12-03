/**
 * cordisBundleOverlay — 官方组合行的宿主 overlay 层（块1b 数据面）。
 *
 * 对齐官方 profile 组装语义：条目列表 = 各 bundle patch 分层叠加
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
    'agent-default-model': { disabled: true },
    'config-editor': { disabled: true },
    // ── 2. IDE 特有配置覆盖 ──
    'system-prompt': {
      config: {
        // info 宿主身份与运行时上下文由 IDE 自有体系提供（与官方 desktop persona 不同）
        includeHarnessIdentity: false,
        includeRuntimeContext: false,
        personaPrefix: '',
      },
    },
    'shell-env': { config: { dshHome: process.cwd() } },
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
    // info 官方沙箱族与本地后端二选一：IDE 当前用 dsh-bash/pwsh-local（宿主直挂），禁用官方行保持行为
    'sandbox': { disabled: true },
    'sandbox-policy': { disabled: true },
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
    'repeat-tool-reminder': { disabled: true },
    // info 官方 web 搜索族：网络检索能力，暂不启用
    'web': { disabled: true },
    'web-search-deepseek': { disabled: true },
    'web-deepseek-api': { disabled: true },
    'web-fetch-http': { disabled: true },
  };
}

/**
 * 组装完整有序组合行：官方 dsh-base 行 + 宿主 overlay 覆盖。
 *
 * 语义对齐官方 patch 分层：overlay 按 id 定位行，`config` 整行替换，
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
    });
  }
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
