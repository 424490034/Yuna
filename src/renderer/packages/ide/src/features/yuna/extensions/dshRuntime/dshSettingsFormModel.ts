/** 设置表单模型：在设置命名空间上暂存字段编辑并在保存时提交（官方 primitives SettingsFormModel 等价实现）。 */
import { createSnapshotStore, type SnapshotStore } from '../../../../../../agent-chat/src/extensions/dshRuntime/dshClientStoreBridge';

/** 设置表单作用域读取到的快照 */
export interface SettingsFormScopeSnapshot<T> {
  /** 是否由 Host 服务该命名空间 */
  status: 'loading' | 'ready' | 'unavailable';
  /** Host 已接受的配置值 */
  value: T | undefined;
  /** 组合默认层 */
  base: unknown;
  /** 用户层原始值 */
  user: unknown;
  /** 是否允许写入 */
  writable: boolean;
  /** 快照修订号（保存时作乐观并发 fencing） */
  revision: number | undefined;
}

/** 保存时提交的路径写入操作 */
export type SettingsFormPathOp =
  | { op: 'set'; path: readonly string[]; value: unknown }
  | { op: 'unset'; path: readonly string[] };

/** 设置表单所依赖的作用域（读取 + 原子写入） */
export interface SettingsFormScope<T> {
  /** 读取当前快照 */
  getSnapshot(): SettingsFormScopeSnapshot<T>;
  /** 订阅快照变化 */
  subscribe(listener: () => void): () => void;
  /** 按修订号围栏批量写入字段变更 */
  mutate(ops: readonly SettingsFormPathOp[], expectedRevision?: number): Promise<boolean>;
}

/** 单个字段草稿解析出的写入动作 */
export type SettingsFieldWrite =
  | { kind: 'set'; value: unknown }
  | { kind: 'clear' };

/** 字段在存档值与草稿文本之间的转换规格 */
export interface SettingsFieldSpec {
  /** 字段名 */
  field: string;
  /** 存档值 → 草稿文本 */
  format: (value: unknown) => string;
  /** 草稿文本 → 写入动作；undefined 表示非法草稿并阻止保存 */
  parse: (text: string) => SettingsFieldWrite | undefined;
}

/** 独立于配置区的凭证类控件（仅写） */
export interface SettingsSecretSpec {
  /** 字段名 */
  field: string;
  /** 提交草稿并返回是否被 Host 接受 */
  write: (text: string) => Promise<boolean>;
}

/** 单个控件的渲染状态 */
export interface SettingsFieldState {
  /** 草稿文本 */
  text: string;
  /** 保存后是否保留用户层覆盖 */
  overridden: boolean;
  /** 草稿是否非法 */
  invalid: boolean;
}

/** 表单级状态 */
export interface SettingsFormShell {
  /** 命名空间是否可用 */
  available: boolean;
  /** 是否可写 */
  writable: boolean;
  /** 是否有待保存编辑 */
  dirty: boolean;
  /** 是否有非法草稿 */
  invalid: boolean;
  /** 是否正在保存 */
  saving: boolean;
  /** 上次保存是否失败 */
  failed: boolean;
}

/** 表单操作面 */
export interface SettingsFormActions {
  /** 暂存某字段草稿 */
  edit: (field: string, text: string) => void;
  /** 暂存清除（回退到默认层） */
  resetField: (field: string) => void;
  /** 提交全部暂存编辑 */
  save: () => void;
  /** 丢弃全部暂存编辑 */
  discard: () => void;
}

/** 一条暂存编辑 */
interface StagedEdit {
  /** 草稿文本 */
  text: string;
  /** 是否强制清除 */
  clear: boolean;
}

/** 一条已解析待执行的写入 */
interface PlannedWrite {
  /** 对应字段 */
  field: string;
  /** 凭证写入或异步确认 */
  run?: () => Promise<boolean>;
  /** 路径写入操作 */
  op?: SettingsFormPathOp;
}

/** 整数字段：空草稿清除字段，非有限数字阻止保存 */
export function settingsNumberField(field: string): SettingsFieldSpec {
  return {
    field,
    format: (value) => (typeof value === 'number' ? String(value) : ''),
    parse: (text) => {
      /** 去除首尾空白后的草稿 */
      const trimmed = text.trim();
      if (trimmed === '') return { kind: 'clear' };
      /** 解析后的数值 */
      const parsed = Number(trimmed);
      return Number.isFinite(parsed) ? { kind: 'set', value: parsed } : undefined;
    },
  };
}

/** 文本字段：空草稿清除字段，其余按去空白文本写入 */
export function settingsTextField(field: string): SettingsFieldSpec {
  return {
    field,
    format: (value) => (typeof value === 'string' ? value : ''),
    parse: (text) => {
      /** 去除首尾空白后的草稿 */
      const trimmed = text.trim();
      return trimmed === '' ? { kind: 'clear' } : { kind: 'set', value: trimmed };
    },
  };
}

/** 单个设置卡片的编辑暂存与保存模型 */
export class SettingsFormModel<T> {
  /** 普通字段规格表 */
  private readonly specs: Map<string, SettingsFieldSpec>;
  /** 凭证字段规格表 */
  private readonly secretSpecs: Map<string, SettingsSecretSpec>;
  /** 当前暂存编辑 */
  private readonly staged = new Map<string, StagedEdit>();
  /** 投影重建监听 */
  private readonly listeners = new Set<() => void>();
  /** 首次编辑时的快照基线（保存 fencing 用） */
  private baseline: SettingsFormScopeSnapshot<T> | undefined;
  /** 作用域快照订阅退订 */
  private readonly unsubscribe: () => void;
  /** 是否正在保存 */
  private saving = false;
  /** 上次保存是否失败 */
  private failed = false;

  constructor(
    private readonly scope: SettingsFormScope<T>,
    specs: SettingsFieldSpec[],
    secrets: SettingsSecretSpec[] = [],
  ) {
    this.specs = new Map(specs.map((spec) => [spec.field, spec]));
    this.secretSpecs = new Map(secrets.map((spec) => [spec.field, spec]));
    this.unsubscribe = scope.subscribe(() => {
      this.publish();
    });
  }

  /** 发布由当前状态计算出的投影 store；作用域或草稿变化时重建 */
  bind<S>(project: () => S): SnapshotStore<S> {
    /** 绑定到投影的 store */
    const store = createSnapshotStore(project());
    this.listeners.add(() => {
      store.set(project());
    });
    return store;
  }

  /** 读取表单级状态 */
  shell(): SettingsFormShell {
    /** 当前作用域快照 */
    const snapshot = this.scope.getSnapshot();
    /** 当前暂存编辑解析出的写入计划 */
    const plan = this.plan();
    return {
      available: snapshot.status === 'ready',
      writable: snapshot.writable,
      dirty: plan.length > 0,
      invalid: plan.some((item) => item.run === undefined && item.op === undefined),
      saving: this.saving,
      failed: this.failed,
    };
  }

  /** 读取单字段控件的渲染状态 */
  field(field: string): SettingsFieldState {
    /** 该字段的暂存编辑 */
    const staged = this.staged.get(field);
    if (this.secretSpecs.has(field)) {
      return { text: staged?.text ?? '', overridden: false, invalid: false };
    }
    /** 字段规格 */
    const spec = this.spec(field);
    if (staged === undefined) {
      return {
        text: spec.format(this.sectionValue(field)),
        overridden: this.stored(field),
        invalid: false,
      };
    }
    /** 草稿解析结果 */
    const write = staged.clear ? { kind: 'clear' as const } : spec.parse(staged.text);
    return {
      text: staged.text,
      overridden: write?.kind === 'set',
      invalid: write === undefined,
    };
  }

  /** 构建绑定到本表单的交互动作 */
  actions(): SettingsFormActions {
    return {
      edit: (field, text) => {
        this.stage(field, { text, clear: false });
      },
      resetField: (field) => {
        this.stage(field, { text: this.spec(field).format(this.baseValue(field)), clear: true });
      },
      save: () => {
        void this.save();
      },
      discard: () => {
        if (this.staged.size === 0 && !this.failed) return;
        this.staged.clear();
        this.baseline = undefined;
        this.failed = false;
        this.publish();
      },
    };
  }

  /** 提交所有暂存编辑；成功后清空草稿，失败保留草稿供修正 */
  async save(): Promise<void> {
    /** 本次保存的写入计划 */
    const plan = this.plan();
    if (
      !plan.length ||
      this.saving ||
      !this.scope.getSnapshot().writable ||
      plan.some((item) => item.run === undefined && item.op === undefined)
    ) {
      return;
    }
    this.saving = true;
    this.failed = false;
    this.publish();
    try {
      /** 路径写入操作列表 */
      const ops = plan.flatMap((item) => (item.op === undefined ? [] : [item.op]));
      /** 当前是否全部被接受 */
      let landed = !ops.length || (await this.scope.mutate(ops, this.baseline?.revision));
      if (!landed) {
        this.failed = true;
        return;
      }
      for (const item of plan) {
        if (item.run) landed = (await item.run()) && landed;
      }
      if (landed) {
        this.staged.clear();
        this.baseline = undefined;
      }
      this.failed = !landed;
    } catch {
      this.failed = true;
    } finally {
      this.saving = false;
      this.publish();
    }
  }

  /** 释放作用域订阅并清空监听 */
  dispose(): void {
    this.unsubscribe();
    this.listeners.clear();
  }

  /** 解析全部暂存编辑为写入计划（按暂存顺序） */
  private plan(): PlannedWrite[] {
    /** 写入计划 */
    const plan: PlannedWrite[] = [];
    for (const [field, staged] of this.staged) {
      /** 凭证字段规格 */
      const secret = this.secretSpecs.get(field);
      if (secret !== undefined) {
        /** 凭证草稿文本 */
        const value = staged.text.trim();
        if (value !== '') plan.push({ field, run: () => secret.write(value) });
        continue;
      }
      /** 字段规格 */
      const spec = this.spec(field);
      if (staged.clear) {
        if (this.stored(field)) plan.push({ field, op: { op: 'unset', path: [field] } });
        continue;
      }
      if (staged.text === spec.format(this.sectionValue(field))) continue;
      /** 草稿解析结果 */
      const write = spec.parse(staged.text);
      if (write === undefined) plan.push({ field });
      else if (write.kind === 'clear') plan.push({ field, op: { op: 'unset', path: [field] } });
      else plan.push({ field, op: { op: 'set', path: [field], value: write.value } });
    }
    return plan;
  }

  /** 暂存一次字段编辑并记录首次基线 */
  private stage(field: string, edit: StagedEdit): void {
    this.baseline ??= this.scope.getSnapshot();
    this.staged.set(field, edit);
    this.failed = false;
    this.publish();
  }

  /** 取字段规格；缺失说明卡片接线错误，直接抛错 */
  private spec(field: string): SettingsFieldSpec {
    /** 字段规格 */
    const spec = this.specs.get(field);
    if (spec === undefined) throw new Error(`plugin card has no field ${field}`);
    return spec;
  }

  /** 当前作用域快照 */
  private snapshotOf(): SettingsFormScopeSnapshot<T> {
    return this.scope.getSnapshot();
  }

  /** 取配置区当前值中的字段值 */
  private sectionValue(field: string): unknown {
    return (this.snapshotOf().value as Record<string, unknown> | undefined)?.[field];
  }

  /** 取组合默认层中的字段值 */
  private baseValue(field: string): unknown {
    return (this.snapshotOf().base as Record<string, unknown> | undefined)?.[field];
  }

  /** 取用户层对象 */
  private userLayer(): Record<string, unknown> | undefined {
    return this.snapshotOf().user as Record<string, unknown> | undefined;
  }

  /** 判断字段是否在用户层存在（是否被覆盖） */
  private stored(field: string): boolean {
    /** 用户层对象 */
    const user = this.userLayer();
    return user !== undefined && Object.hasOwn(user, field);
  }

  /** 通知全部投影监听者重建 */
  private publish(): void {
    for (const listener of this.listeners) listener();
  }
}
