/**
 * dshAuxiliaryTaskModels — 插件任务模型设置的数据面（渲染层）。
 *
 * 复用宿主现有 `cordis:remoteCall` 桥访问 DSH Host 能力：
 *   - `models/catalog`：可用模型分组、默认模型与 auxiliarySlots（活动任务声明）；
 *   - `settings/describe`：各 Loader 行的设置视图（含 revision 与合并默认值）；
 *   - `settings/mutate`：按路径写入任务的 `model` / `reasoningEffort`（带 revision 围栏）。
 *
 * 任务归属口径：任务声明的 `rowId` 必须命中当前插件 bundle 的启用行，且
 * `settingsNs` 必须出现在设置描述中（与官方 `plugins.bundle.settings` 贡献一致）。
 */
import type { DshConfigPathOp } from './dshConfigFormsBridge';

/** 平台 shell 类型 */
type ShellApi = NonNullable<Window['yunaShell']>;

/** 精确模型路由 */
export interface DshAuxiliaryRoute {
  /** 提供方 id */
  provider: string;
  /** 模型 id */
  model: string;
}

/** 任务模型选择：精确路由或跟随共享默认 / 当前会话主模型 */
export type DshAuxiliaryTaskModel = DshAuxiliaryRoute | 'auxiliary' | 'primary';

/** 任务声明的标签（字符串或按语言键映射） */
export type DshAuxiliaryLabel = string | Readonly<Record<string, string>>;

/** auxiliaryModel 任务声明（与官方 AuxiliarySlotDescriptor 同形） */
export interface DshAuxiliaryTask {
  /** 任务 id */
  id: string;
  /** 声明插件的 Loader 行 id（缺省为内置任务页） */
  rowId?: string;
  /** 任务偏好的独立设置命名空间（auxiliary-model-<task>） */
  settingsNs: string;
  /** 任务展示名 */
  label: DshAuxiliaryLabel;
  /** 未显式覆盖时跟随的模型策略 */
  defaultModel: 'primary' | 'auxiliary';
  /** 未显式覆盖时推理强度的回落策略 */
  defaultEffort: 'lowest' | 'inherit';
  /** 任务特有的数据或权限提示 */
  notice?: 'history' | 'fullAccess' | 'sessionLog';
}

/** 单个模型的路由与推理强度元数据 */
export interface DshAuxiliaryModelOption {
  /** 模型 id */
  id: string;
  /** 模型展示名 */
  name: string;
  /** 推理强度可选值 */
  reasoning?: {
    /** 可选强度 */
    efforts: ReadonlyArray<{ id: string; name: string }>;
    /** 默认强度 */
    defaultEffort?: string;
  };
}

/** 提供方模型分组 */
export interface DshAuxiliaryModelGroup {
  /** 提供方 id */
  id: string;
  /** 提供方展示名 */
  name: string;
  /** 分组内模型 */
  models: readonly DshAuxiliaryModelOption[];
}

/** models/catalog 消费面 */
export interface DshAuxiliaryModelCatalog {
  /** 部署默认模型 */
  default: DshAuxiliaryRoute & { reasoningEffort?: string };
  /** 活动任务声明（auxiliary 服务缺失时缺省） */
  auxiliarySlots?: readonly DshAuxiliaryTask[];
  /** 跟随共享默认时的自动路由 */
  auxiliaryAutomatic?: DshAuxiliaryRoute | 'primary' | null;
  /** 提供方模型分组 */
  groups: readonly DshAuxiliaryModelGroup[];
}

/** 设置命名空间视图消费面 */
export interface DshAuxiliarySettingsNamespace {
  /** 命名空间 id（即 Loader 行 id） */
  ns: string;
  /** 合并默认值后的配置值 */
  value?: unknown;
  /** 写入围栏 revision */
  revision: number;
}

/** settings/describe 消费面 */
export interface DshAuxiliarySettingsView {
  /** 全部设置命名空间 */
  namespaces: readonly DshAuxiliarySettingsNamespace[];
  /** 宿主是否接受写入 */
  writable: boolean;
}

/** 任务与其设置命名空间的绑定 */
export interface DshAuxiliaryTaskBinding {
  /** 任务声明 */
  task: DshAuxiliaryTask;
  /** 任务设置命名空间 */
  namespace: DshAuxiliarySettingsNamespace;
}

/** 任务模型设置读取结果 */
export interface DshAuxiliaryTaskSettings {
  /** 模型目录 */
  catalog: DshAuxiliaryModelCatalog;
  /** 设置文档 */
  settings: DshAuxiliarySettingsView;
  /** 当前插件可编辑的任务 */
  tasks: readonly DshAuxiliaryTaskBinding[];
}

/** 远程调用失败（保留宿主错误码） */
export class DshAuxiliaryRemoteError extends Error {
  /** 宿主错误码 */
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'DshAuxiliaryRemoteError';
    this.code = code;
  }
}

/** 判断值是否为普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 读取精确路由（provider/model 均为字符串） */
function readRoute(value: unknown): DshAuxiliaryRoute | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  return typeof value.provider === 'string' && typeof value.model === 'string'
    ? { provider: value.provider, model: value.model }
    : undefined;
}

/** 读取模型偏好原始值：精确路由或策略关键字 */
function readSavedModel(value: unknown): DshAuxiliaryTaskModel | undefined {
  if (value === 'auxiliary' || value === 'primary') {
    return value;
  }
  return readRoute(value);
}

/**
 * 通过宿主 remote 桥调用一个 DSH Host 端点。
 * @param shell 平台 shell
 * @param namespace remote 命名空间
 * @param method remote 方法名
 * @param args 方法入参
 * @returns 方法返回值
 */
async function callRemote<T>(
  shell: ShellApi,
  namespace: string,
  method: string,
  args: readonly unknown[],
): Promise<T> {
  const response = (await shell.invoke('cordis:remoteCall', { namespace, method, args })) as
    | { ok: true; value: T }
    | { ok: false; error?: { code?: unknown; message?: unknown } };
  if (response && response.ok === true) {
    return response.value;
  }
  const code = typeof response?.error?.code === 'string' ? response.error.code : 'gateway/unavailable';
  const message = typeof response?.error?.message === 'string' ? response.error.message : 'remote call failed';
  throw new DshAuxiliaryRemoteError(code, message);
}

/**
 * 读取当前插件 bundle 的行视图（含禁用状态）。
 * @param shell 平台 shell
 * @param installDir 插件安装目录
 * @returns 行视图列表
 */
export async function listDshAuxiliaryBundleRows(
  shell: ShellApi,
  installDir: string,
): Promise<Array<{ id: string; disabled: boolean }>> {
  const response = (await shell.invoke('plugins:listBundleRows', { installDir })) as {
    ok?: boolean;
    rows?: Array<{ id?: unknown; disabled?: unknown }>;
    error?: unknown;
  };
  if (!response?.ok || !Array.isArray(response.rows)) {
    throw new DshAuxiliaryRemoteError('plugins/list-failed', String(response?.error ?? 'bundle rows unavailable'));
  }
  return response.rows
    .filter((row) => typeof row.id === 'string' && row.id.length > 0)
    .map((row) => ({ id: String(row.id), disabled: row.disabled === true }));
}

/**
 * 从模型目录与设置文档中挑选当前插件可编辑的任务。
 * @param catalog 模型目录
 * @param settings 设置描述
 * @param enabledRowIds 当前 bundle 的启用行 id 集合
 * @returns 任务与命名空间绑定（按目录顺序）
 */
export function selectDshAuxiliaryTasks(
  catalog: DshAuxiliaryModelCatalog,
  settings: DshAuxiliarySettingsView,
  enabledRowIds: ReadonlySet<string>,
): DshAuxiliaryTaskBinding[] {
  const slots = catalog.auxiliarySlots ?? [];
  return slots.flatMap((task) => {
    if (task.rowId === undefined || !enabledRowIds.has(task.rowId)) {
      return [];
    }
    const namespace = settings.namespaces.find((row) => row.ns === task.settingsNs);
    return namespace ? [{ task, namespace }] : [];
  });
}

/**
 * 读取一个任务（或共享默认）当前模型与推理强度偏好。
 * @param namespace 设置命名空间
 * @param task 任务声明（缺省读共享默认）
 * @returns 归一后的偏好
 */
export function readDshAuxiliaryPreference(
  namespace: DshAuxiliarySettingsNamespace,
  task?: DshAuxiliaryTask,
): { model: DshAuxiliaryTaskModel | 'automatic'; reasoningEffort?: string } {
  const value = isRecord(namespace.value) ? namespace.value : {};
  const saved = readSavedModel(value.model);
  const reasoningEffort = typeof value.reasoningEffort === 'string' ? value.reasoningEffort : undefined;
  if (!task) {
    return { model: saved ?? 'automatic', ...(reasoningEffort === undefined ? {} : { reasoningEffort }) };
  }
  const policy = saved === 'auxiliary' || saved === 'primary' ? saved : task.defaultModel;
  return { model: saved !== undefined && typeof saved !== 'string' ? saved : policy, ...(reasoningEffort === undefined ? {} : { reasoningEffort }) };
}

/**
 * 生成一次模型/推理强度写入的路径操作（模型变更会清除该任务的推理覆盖）。
 * @param model 选择的新模型
 * @param effort 新推理强度；undefined 表示清空覆盖，空串表示只清覆盖
 * @returns 有序路径操作
 */
export function buildDshAuxiliaryModelEdits(
  model: DshAuxiliaryTaskModel | 'automatic' | undefined,
  effort?: string,
): DshConfigPathOp[] {
  const clear: DshConfigPathOp = { op: 'unset', path: ['reasoningEffort'] };
  if (effort !== undefined) {
    return effort === '' ? [clear] : [{ op: 'set', path: ['reasoningEffort'], value: effort }];
  }
  return model === undefined ? [] : [{ op: 'set', path: ['model'], value: model }, clear];
}

/**
 * 计算当前选择用于展示推理强度能力的预览路由。
 * @param catalog 模型目录
 * @param model 当前任务模型选择
 * @returns 精确路由；无法确定时为 undefined
 */
export function previewDshAuxiliaryRoute(
  catalog: DshAuxiliaryModelCatalog,
  model: DshAuxiliaryTaskModel,
): DshAuxiliaryRoute | undefined {
  if (typeof model !== 'string') {
    return model;
  }
  const primary: DshAuxiliaryRoute = { provider: catalog.default.provider, model: catalog.default.model };
  if (model === 'primary') {
    return primary;
  }
  const target = catalog.auxiliaryAutomatic;
  if (target === 'primary') {
    return primary;
  }
  return target ?? undefined;
}

/**
 * 读取某个精确路由支持的推理强度列表。
 * @param catalog 模型目录
 * @param route 精确路由
 * @returns 可选强度（无推理元数据时为空）
 */
export function readDshAuxiliaryEfforts(
  catalog: DshAuxiliaryModelCatalog,
  route: DshAuxiliaryRoute | undefined,
): ReadonlyArray<{ id: string; name: string }> {
  if (!route) {
    return [];
  }
  const model = catalog.groups.find((group) => group.id === route.provider)?.models.find((item) => item.id === route.model);
  return model?.reasoning?.efforts ?? [];
}

/**
 * 解析任务标签：字符串直用，多语言对象按当前界面语言取值。
 * @param label 任务声明标签
 * @param locale 界面语言
 * @returns 展示文本
 */
export function resolveDshAuxiliaryLabel(label: DshAuxiliaryLabel, locale: string): string {
  if (typeof label === 'string') {
    return label;
  }
  const chineseKey = locale.toLowerCase().startsWith('zh') ? Object.keys(label).find((key) => key.toLowerCase().startsWith('zh')) : undefined;
  return (chineseKey ? label[chineseKey] : undefined) ?? label[locale] ?? label.en ?? Object.values(label)[0] ?? '';
}

/**
 * 加载当前插件的任务模型设置：行归属 → 模型目录 + 设置文档 → 任务绑定。
 * @param shell 平台 shell
 * @param installDir 插件安装目录
 * @returns 模型目录、设置文档与任务绑定
 */
export async function loadDshAuxiliaryTaskSettings(
  shell: ShellApi,
  installDir: string,
): Promise<DshAuxiliaryTaskSettings> {
  const rows = await listDshAuxiliaryBundleRows(shell, installDir);
  const enabledRowIds = new Set(rows.filter((row) => !row.disabled).map((row) => row.id));
  if (enabledRowIds.size === 0) {
    return {
      catalog: { default: { provider: '', model: '' }, groups: [] },
      settings: { namespaces: [], writable: true },
      tasks: [],
    };
  }
  const [catalog, settings] = await Promise.all([
    callRemote<DshAuxiliaryModelCatalog>(shell, 'models', 'catalog', []),
    callRemote<DshAuxiliarySettingsView>(shell, 'settings', 'describe', []),
  ]);
  return { catalog, settings, tasks: selectDshAuxiliaryTasks(catalog, settings, enabledRowIds) };
}

/**
 * 写入一个任务的模型偏好（revision 围栏由 Host 校验）。
 * @param shell 平台 shell
 * @param namespace 写入前的命名空间视图
 * @param ops 路径操作
 * @returns 写入后的命名空间视图
 */
export async function writeDshAuxiliaryTaskPreference(
  shell: ShellApi,
  namespace: DshAuxiliarySettingsNamespace,
  ops: readonly DshConfigPathOp[],
): Promise<DshAuxiliarySettingsNamespace> {
  return callRemote<DshAuxiliarySettingsNamespace>(shell, 'settings', 'mutate', [namespace.ns, ops, namespace.revision]);
}
