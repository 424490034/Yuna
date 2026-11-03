// info 诊断检查定义类型：检查实现与共享目录在这里对接
// info 目录声明域/层级/依赖/修复元数据，定义只承载 run 与 fixes 实现

import type {
  DoctorCheckId,
  DoctorEvidenceItem,
  DoctorFixId,
  DoctorCheckOutcome,
} from '../../../../shared/types/doctor';

// info 运行上下文基础：取消信号 + 运行内共享探测（同 key 只执行一次，跨层复用）
export interface DoctorContextBase {
  readonly signal: AbortSignal;
  share<T>(key: string, factory: (signal: AbortSignal) => Promise<T>): Promise<T>;
}

// info 检查运行上下文（当前为全局运行，后续扩展模型/会话维度时在此追加 subject 事实）
export type DoctorContext = DoctorContextBase;

// info 检查探测产物：结论 + 开发者信息 + 证据（devMessage 仅进诊断包，不进界面）
export type DoctorProbeOutcome<Id extends DoctorCheckId> = DoctorCheckOutcome<Id> & {
  readonly devMessage?: string;
  readonly evidence?: readonly DoctorEvidenceItem[];
};

// info 修复执行产物
export type DoctorFixOutcome =
  | { readonly status: 'fixed' | 'requires_relaunch' }
  | { readonly status: 'failed'; readonly message: string };

// info 修复上下文：定向修复携带 target
export type DoctorFixContext = DoctorContextBase & { readonly target?: string };

// info 修复处理器签名
export type DoctorFixHandler = (ctx: DoctorFixContext) => Promise<DoctorFixOutcome>;

// info 检查定义：run 必须实现；fixes 按目录声明逐一实现（目录未声明修复项时为空表）
export interface DoctorCheckDefinition<Id extends DoctorCheckId> {
  readonly id: Id;
  // info 覆盖层级默认超时（quick 1s / live 15s）
  readonly timeoutMs?: number;
  run(ctx: DoctorContext): Promise<DoctorProbeOutcome<Id>>;
  readonly fixes: { readonly [Fix in DoctorFixId<Id>]: DoctorFixHandler };
}

// info 检查定义构造器：固定 id 泛型，保证 run/fixes 与目录条目保持一致
export function defineDoctorCheck<Id extends DoctorCheckId>(def: DoctorCheckDefinition<Id>): DoctorCheckDefinition<Id> {
  return def;
}

// info 引擎视角的检查形状（目录元数据剥离后的可执行形态，fixes 按字符串索引供运行时查表）
export interface DoctorEngineDefinition {
  readonly timeoutMs?: number;
  run(ctx: DoctorContext): Promise<DoctorProbeOutcome<DoctorCheckId>>;
  readonly fixes: Readonly<Record<string, (ctx: DoctorFixContext) => Promise<DoctorFixOutcome>>>;
}

// info 注册表契约：目录收录的每个检查都必须有实现（缺一编译报错）
export type DoctorCheckRegistry = {
  readonly [Id in DoctorCheckId]: DoctorCheckDefinition<Id>;
};
