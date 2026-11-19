// info 诊断引擎共享契约（检查目录 = 单一事实源）
// info 渲染层与主进程共用：目录声明每个检查的域/层级/作用域/修复项/详情变体/前置依赖，
// info 主进程注册表缺实现或渲染层引用未声明的修复项/详情，均在编译期报错

// info 证据数据的可传播级别（复制/导出视图按 allowlist 过滤）
export type DoctorDataClass = 'public' | 'local_only';

// info 结论归因：用户可自行修复 / 平台缺陷 / 瞬时故障
export type DoctorAttribution = 'user-fixable' | 'app-bug' | 'transient';

// info 检查层级：quick 快扫（默认）/ live 深扫（含联网探测）
export type DoctorTier = 'quick' | 'live';

// info 检查域（报告分组展示用）
export type DoctorDomain = 'runtime' | 'mcp' | 'install' | 'storage' | 'network' | 'logs';

// info 修复项元数据：targeted 定向修复 / reversible 可逆（有备份）/ relaunch 需重启生效
export interface DoctorFixMeta {
  readonly id: string;
  readonly targeted?: true;
  readonly reversible: boolean;
  readonly relaunch: boolean;
}

// info 检查作用域：global 全局快扫；后续扩展模型/会话维度时再放宽为事实键数组
export type DoctorCheckScope = 'global' | 'any';

// info 证据项：一条支撑结论的事实（dataClass 控制能否进入复制/导出视图）
export interface DoctorEvidenceItem {
  readonly key: string;
  readonly value: string | number | boolean;
  readonly dataClass: DoctorDataClass;
}

// info 检查结论动作：修复项（targeted 修复携带 target 定位实例）/ 跳转设置页（按需扩展 open_path 等形态）
export type DoctorAction =
  | { readonly kind: 'fix'; readonly fixId: string; readonly target?: string }
  | { readonly kind: 'navigate'; readonly target: string };

// info 检查结论状态
export type DoctorCheckStatus = 'pass' | 'warn' | 'fail' | 'skip' | 'error';

// info 报告基础信息（basics 各键的 dataClass 决定投影行为）
export interface DoctorBasics {
  readonly version: string;
  readonly platform: NodeJS.Platform;
  readonly arch: string;
}

// info 报告 TTL：超过该时长的报告视为过期，修复动作拒绝执行
export const DOCTOR_REPORT_TTL_MS = 10 * 60 * 1000;

// ====== 检查项标识与目录 ======

// info 检查目录条目清单（新增检查 = 此处加 id + 目录加条目 + registry 补实现）
export const DOCTOR_CHECK_IDS = [
  'runtime-managed-tools',
  'runtime-claude-login',
  'runtime-node-version',
  'runtime-dependencies',
  'runtime-models-available',
  'runtime-skills-health',
  'lsp-servers-health',
  'opencode-boot-health',
  'mcp-servers-connected',
  'install-update-available',
  'storage-disk-space',
  'network-online',
  'logs-recent-findings',
] as const;

export type DoctorCheckId = (typeof DOCTOR_CHECK_IDS)[number];

// info 单条目录元数据：fixes 声明该检查可提供的修复项，details 声明可发出的结论变体
export interface DoctorCheckMeta {
  readonly domain: DoctorDomain;
  readonly tier: DoctorTier;
  readonly scope: DoctorCheckScope;
  readonly fixes: readonly DoctorFixMeta[];
  readonly details: readonly string[];
  readonly requires: readonly DoctorCheckId[];
}

// info 检查目录：新增检查 = 在 DOCTOR_CHECK_IDS 加 id + 在此加条目 + registry 补实现（缺一编译报错）
// info requires 显式标注共享类型（as const 下空数组会被收窄为 never 元组，阻断 includes 等成员判定）
export const DOCTOR_CHECK_CATALOG = {
  'runtime-managed-tools': {
    domain: 'runtime',
    tier: 'quick',
    scope: 'global',
    fixes: [{ id: 'reinstall', targeted: true, reversible: false, relaunch: false }],
    details: ['inventory-incomplete', 'operation-in-flight', 'broken-install', 'version-mismatch'],
    requires: [] as readonly DoctorCheckId[],
  },
  'runtime-claude-login': {
    domain: 'runtime',
    tier: 'quick',
    scope: 'global',
    fixes: [],
    details: ['not-logged-in'],
    requires: [] as readonly DoctorCheckId[],
  },
  'runtime-node-version': {
    domain: 'runtime',
    tier: 'quick',
    scope: 'global',
    fixes: [],
    details: ['outdated', 'unknown-version'],
    requires: [] as readonly DoctorCheckId[],
  },
  'runtime-dependencies': {
    domain: 'runtime',
    tier: 'quick',
    scope: 'global',
    fixes: [],
    details: ['missing-modules'],
    requires: [] as readonly DoctorCheckId[],
  },
  'runtime-models-available': {
    domain: 'runtime',
    tier: 'quick',
    scope: 'global',
    fixes: [],
    details: ['no-model-configured', 'credentials-missing', 'unresolvable'],
    requires: [] as readonly DoctorCheckId[],
  },
  'runtime-skills-health': {
    domain: 'runtime',
    tier: 'quick',
    scope: 'global',
    fixes: [{ id: 'import-system-skill', targeted: true, reversible: false, relaunch: false }],
    details: ['unimported-system-skills'],
    requires: [] as readonly DoctorCheckId[],
  },
  'lsp-servers-health': {
    domain: 'runtime',
    tier: 'quick',
    scope: 'global',
    fixes: [],
    details: ['servers_failed', 'disabled'],
    requires: [] as readonly DoctorCheckId[],
  },
  'opencode-boot-health': {
    domain: 'runtime',
    tier: 'quick',
    scope: 'global',
    fixes: [{ id: 'cleanup-legacy-plugins', reversible: true, relaunch: false }],
    details: ['legacy-plugins', 'npx-mcp-heavy', 'unreadable'],
    requires: [] as readonly DoctorCheckId[],
  },
  'mcp-servers-connected': {
    domain: 'mcp',
    tier: 'quick',
    scope: 'global',
    fixes: [{ id: 'restart', targeted: true, reversible: true, relaunch: false }],
    details: ['server_errors'],
    requires: [] as readonly DoctorCheckId[],
  },
  'install-update-available': {
    domain: 'install',
    tier: 'quick',
    scope: 'global',
    fixes: [],
    details: ['available'],
    requires: [] as readonly DoctorCheckId[],
  },
  'storage-disk-space': {
    domain: 'storage',
    tier: 'quick',
    scope: 'global',
    fixes: [],
    details: ['critical', 'low'],
    requires: [] as readonly DoctorCheckId[],
  },
  'network-online': {
    domain: 'network',
    tier: 'quick',
    scope: 'global',
    fixes: [],
    details: ['offline'],
    requires: [] as readonly DoctorCheckId[],
  },
  'logs-recent-findings': {
    domain: 'logs',
    tier: 'quick',
    scope: 'global',
    fixes: [],
    details: ['recent_errors'],
    requires: [] as readonly DoctorCheckId[],
  },
} as const satisfies { readonly [Id in DoctorCheckId]: DoctorCheckMeta };

// info 检查目录条目类型
export type DoctorCheckCatalog = typeof DOCTOR_CHECK_CATALOG;

// info 详情变体按检查 id 收窄
export type DoctorDetailVariant<Id extends DoctorCheckId = DoctorCheckId> =
  DoctorCheckCatalog[Id]['details'][number];

// info 检查目录声明的修复项 id 按检查收窄
export type DoctorFixId<Id extends DoctorCheckId> = DoctorCheckCatalog[Id]['fixes'][number]['id'];

// info 详情：变体 + 插值参数（i18n 渲染用）
export interface DoctorDetail<Id extends DoctorCheckId = DoctorCheckId> {
  readonly variant: DoctorDetailVariant<Id>;
  readonly params?: Readonly<Record<string, string | number>>;
}

// info 检查结论业务形态（不含引擎附加的耗时；skip/skippedBy/error 由引擎层合成）
export type DoctorCheckOutcome<Id extends DoctorCheckId = DoctorCheckId> =
  | { readonly status: 'pass'; readonly detail?: DoctorDetail<Id> }
  | { readonly status: 'skip'; readonly detail: DoctorDetail<Id> }
  | {
      readonly status: 'warn' | 'fail';
      readonly attribution: DoctorAttribution;
      readonly detail: DoctorDetail<Id>;
      readonly actions: readonly DoctorAction[];
    };

// info 单项检查结论（引擎执行产物，含耗时）
export type DoctorCheckResult<Id extends DoctorCheckId = DoctorCheckId> = {
  readonly id: Id;
  readonly durationMs: number;
} & (
  | DoctorCheckOutcome<Id>
  | { readonly status: 'skip'; readonly skippedBy: DoctorCheckId }
  | { readonly status: 'error'; readonly message: string }
) & { readonly evidence?: readonly DoctorEvidenceItem[] };

// info 报告汇总：各状态计数
export type DoctorReportSummary = Readonly<Record<DoctorCheckStatus, number>>;

// info 诊断报告（completed 态产物）
export interface DoctorReport {
  readonly schemaVersion: 1;
  readonly runId: string;
  readonly tier: DoctorTier;
  readonly selectedCheckIds: readonly DoctorCheckId[];
  readonly startedAt: string;
  readonly finishedAt: string;
  readonly expiresAt: string;
  readonly basics: DoctorBasics;
  readonly results: readonly DoctorCheckResult[];
  readonly summary: DoctorReportSummary;
}

// info 检查进行中快照（渲染层轮询渲染进度）
export interface DoctorExecutionSnapshot {
  readonly results: readonly DoctorCheckResult[];
  readonly activeCheckIds: readonly DoctorCheckId[];
}

// info 诊断状态机（渲染层轮询读取）
export type DoctorState =
  | { readonly status: 'idle' }
  | {
      readonly status: 'running';
      readonly runId: string;
      readonly tier: DoctorTier;
      readonly selectedCheckIds: readonly DoctorCheckId[];
      readonly startedAt: string;
      readonly results: readonly DoctorCheckResult[];
      readonly activeCheckIds: readonly DoctorCheckId[];
    }
  | { readonly status: 'completed'; readonly report: DoctorReport }
  | {
      readonly status: 'canceled' | 'failed';
      readonly runId: string;
      readonly selectedCheckIds: readonly DoctorCheckId[];
    };

// info 诊断运行结果（同步返回值）
export type DoctorRunResult =
  | { readonly status: 'completed'; readonly report: DoctorReport }
  | { readonly status: 'canceled'; readonly runId: string }
  | { readonly status: 'busy'; readonly runId: string };

export type DoctorCancelResult = { readonly status: 'canceled' | 'not_running' };

// info 修复请求：绑定到某次运行的结论（checkId/fixId 合法性由共享层守卫校验；targeted 修复携带 target）
export interface DoctorFixRequest {
  readonly runId: string;
  readonly checkId: DoctorCheckId;
  readonly fixId: string;
  readonly target?: string;
}

// info 诊断报告导出结果：可直接复制，或已落盘为可交付诊断包
export type DoctorReportExportResult =
  | { readonly status: 'ok'; readonly text: string; readonly markdown: string }
  | { readonly status: 'missing_report' };

// info 诊断包导出结果：归档路径与条目
export type DoctorBundleExportResult =
  | { readonly status: 'exported'; readonly path: string; readonly files: readonly string[] }
  | { readonly status: 'missing_report' }
  | { readonly status: 'failed'; readonly message: string };

// info 修复结果：stale 表示拒绝执行（运行已被替代 / 报告过期 / 结论已变化）
export type DoctorFixResult =
  | { readonly status: 'fixed' | 'requires_relaunch'; readonly result: DoctorCheckResult }
  | { readonly status: 'failed'; readonly message: string; readonly result: DoctorCheckResult }
  | {
      readonly status: 'stale';
      readonly reason: 'run_superseded' | 'report_expired' | 'finding_changed' | 'fix_not_allowed';
      readonly result?: DoctorCheckResult;
    };
