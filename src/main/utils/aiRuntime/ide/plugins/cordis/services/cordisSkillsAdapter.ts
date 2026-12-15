/**
 * cordisSkillsAdapter — cordis `ctx.skills` 服务实现（宿主侧）。
 *
 * 职责：
 *   1. 暴露 DSH 兼容技能面：register / registerProvider / list / snapshot / get
 *   2. 注册时投影进 cordis 贡献注册表（宿主技能合并段）
 *   3. rank 常量与冲突裁决：同层小 rank 胜；runtime 层重名仅告警（no-op disposer）
 *
 * 约束：
 *   - slug 归一为小写；空 slug 拒绝
 *   - catalog 描述按 500 字符归一（注册表内统一处理）
 */
import { registerCordisSkill, unregisterCordisSkill } from '../cordisContributionRegistry';
import { getSharedPluginState } from '../../sharedPluginState';

/** 技能来源层级（rank 越小优先级越高） */
export const SKILL_RANK = {
  /** 运行时注册（插件 apply 期） */
  RUNTIME: 250,
  /** 随应用内置 */
  BUNDLED: 600,
} as const;

/** 技能定义（DSH 风格最小面） */
export interface CordisSkillDefinitionLike {
  /** 技能标识（小写 slug） */
  name: string;
  /** 展示名 */
  title?: string;
  /** 描述 */
  description?: string;
  /** 正文内容 */
  content?: string;
  /** 来源层级（缺省 RUNTIME） */
  rank?: number;
}

/** 技能提供者控制句柄（新版官方契约） */
export interface CordisSkillProviderControl {
  /** 让注册表重新收集该提供者 */
  invalidate: () => void;
  /** 提供者生命周期信号（卸载时中止） */
  signal: AbortSignal;
}

/** 已注册技能（含归属、rank 与声明顺序） */
interface SkillRecord {
  /** 定义 */
  definition: CordisSkillDefinitionLike;
  /** 提供者插件 */
  pluginId: string;
  /** 层级 */
  rank: number;
  /** 声明序号（同 rank 时先到先得） */
  order: number;
}

/** 技能表、声明序号与工作目录来源（跨 chunk 共享单例） */
const skillsState = getSharedPluginState('cordisSkillsAdapter.state', () => ({
  /** 全局技能表（slug → 按优先级排序的候选栈，首位为当前生效项） */
  skills: new Map<string, SkillRecord[]>(),
  /** 全局声明序号（裁决同 rank 冲突用） */
  skillOrder: 0,
  /** 技能发现的工作目录来源（宿主挂载后注入；缺省取进程目录） */
  workspaceDirectoryProvider: (() => process.cwd()) as () => string,
}));
const skills = skillsState.skills;

/**
 * 配置技能发现的工作目录来源
 *
 * 新版官方提供者（filesystem 等）的 `list(options)` 依据 `options.cwd` 决定扫描哪些项目根，
 * 宿主在挂载 workingDirectory 服务后注入当前工作区根。
 *
 * @param provider 返回工作目录绝对路径
 */
export function configureCordisSkillsWorkspaceDirectory(provider: () => string): void {
  skillsState.workspaceDirectoryProvider = provider;
}

/**
 * 清空工作目录来源（运行时关闭时调用）
 */
export function resetCordisSkillsWorkspaceDirectory(): void {
  skillsState.workspaceDirectoryProvider = () => process.cwd();
}

/**
 * 归一技能 slug（trim + 小写）
 *
 * @param raw 原始名
 * @returns 归一 slug
 */
function normalizeSlug(raw: string): string {
  return raw.trim().toLowerCase();
}

/**
 * 候选排序（rank 小者优先，同 rank 声明序号小者优先）
 *
 * @param left 候选
 * @param right 候选
 * @returns 比较结果
 */
function compareSkillRecord(left: SkillRecord, right: SkillRecord): number {
  return left.rank - right.rank || left.order - right.order;
}

/**
 * 读取某 slug 的生效候选（栈顶）
 *
 * @param slug 归一后的 slug
 * @returns 生效记录；无候选时 undefined
 */
function activeSkillRecord(slug: string): SkillRecord | undefined {
  return skills.get(slug)?.[0];
}

/**
 * 查找技能定义
 *
 * @param slug 技能标识
 * @returns 定义；未注册返回 undefined
 */
export function findCordisSkill(slug: string): CordisSkillDefinitionLike | undefined {
  return activeSkillRecord(normalizeSlug(slug))?.definition;
}

/**
 * 列出全部技能定义（按生效记录的 rank 升序、声明顺序）
 *
 * @returns 定义数组
 */
export function listCordisSkills(): CordisSkillDefinitionLike[] {
  return [...skills.values()]
    .map((records) => records[0])
    .filter((record): record is SkillRecord => record !== undefined)
    .sort(compareSkillRecord)
    .map((record) => record.definition);
}

/**
 * 创建某插件的 skills 服务实例
 *
 * @param pluginId 插件 id
 * @param onWarn 告警回调（重名等非致命问题）
 * @returns DSH 兼容 skills 服务对象
 */
export function createCordisSkillsService(
  pluginId: string,
  onWarn: (message: string) => void = () => undefined,
): Record<string, unknown> {
  /** 本插件已注册技能 */
  const local = new Map<string, CordisSkillDefinitionLike>();

  /**
   * 注册技能（候选入栈，按 rank/声明顺序决定生效项；不覆盖他人定义，可回退）
   *
   * @param definition 技能定义
   * @returns 取消注册函数
   */
  const register = (definition: CordisSkillDefinitionLike): (() => void) => {
    const slug = normalizeSlug(typeof definition?.name === 'string' ? definition.name : '');
    if (!slug) {
      throw new Error(`invalid cordis skill name "${definition?.name ?? ''}"`);
    }
    const rank = typeof definition.rank === 'number' ? definition.rank : SKILL_RANK.RUNTIME;
    skillsState.skillOrder += 1;
    const record: SkillRecord = { definition, pluginId, rank, order: skillsState.skillOrder };
    const stack = skills.get(slug) ?? [];
    stack.push(record);
    stack.sort(compareSkillRecord);
    skills.set(slug, stack);
    // info 同一 slug 同名贡献只允许一条：入栈后按生效项同步注册表
    syncSkillContribution(slug);
    local.set(slug, definition);
    const previousActive = activeSkillRecord(slug)?.definition;

    let disposed = false;
    return () => {
      if (disposed) return;
      disposed = true;
      local.delete(slug);
      const currentStack = skills.get(slug) ?? [];
      const remaining = currentStack.filter((item) => item !== record);
      if (remaining.length === 0) {
        skills.delete(slug);
      } else {
        skills.set(slug, remaining);
      }
      // info 覆盖者卸载后，次优先候选自动恢复为生效项（能力不丢失）
      const nextActive = activeSkillRecord(slug)?.definition;
      if (nextActive !== previousActive || remaining.length === 0) {
        syncSkillContribution(slug);
      }
    };
  };

  /**
   * 按当前生效候选同步贡献注册表（撤销旧条目后写入新条目）
   *
   * @param slug 归一后的 slug
   */
  function syncSkillContribution(slug: string): void {
    // info 撤销该 slug 的旧贡献（可能来自本插件或其他插件）
    unregisterCordisSkill(slug);
    const active = activeSkillRecord(slug);
    if (!active) {
      return;
    }
    registerCordisSkill({
      pluginId: active.pluginId,
      slug,
      name: active.definition.title ?? slug,
      description: active.definition.description ?? '',
      content: active.definition.content ?? '',
    });
  }

  /**
   * 注册技能提供者
   *
   * 兼容两代契约：
   *   - 旧形态：`provider()` 直接返回技能数组（一次性收集）
   *   - 新形态：`provider(control)` 接收控制句柄并返回带 `list`/`get` 的提供者对象；
   *     句柄提供 `invalidate()`（让注册表重新收集该提供者）与 `signal`（卸载时中止其后台工作）
   *
   * @param provider 技能提供者
   * @returns 取消注册函数（回收全部）
   */
  const registerProvider = (
    provider:
      | (() => CordisSkillDefinitionLike[] | Promise<CordisSkillDefinitionLike[]>)
      | ((control: CordisSkillProviderControl) => unknown),
  ): (() => void) => {
    let disposed = false;
    const disposers: Array<() => void> = [];
    // info 提供者控制句柄：卸载或重新收集时中止其下载等后台任务
    const abort = new AbortController();
    const control: CordisSkillProviderControl = {
      invalidate: () => {
        // info 重新收集前先撤销旧条目，避免重复登记
        clearCollected();
        collectFromProviderObject();
      },
      signal: abort.signal,
    };

    /** 清空已收集技能（重新收集或卸载前调用） */
    const clearCollected = (): void => {
      for (const off of disposers) off();
      disposers.length = 0;
    };

    /** 收集并登记一批技能定义 */
    const collect = (items: CordisSkillDefinitionLike[]): void => {
      if (disposed) return;
      for (const item of items) {
        disposers.push(register(item));
      }
    };

    /** 重新收集（新形态：调用 provider(control) 后读取其 list()） */
    const collectFromProviderObject = (): void => {
      try {
        const produced = provider(control);
        void Promise.resolve(produced)
          .then((result) => {
            if (disposed || !result || typeof result !== 'object') return;
            // info 新形态：提供者对象暴露 list(options) 返回当前全部技能
            const listFn = (result as { list?: unknown }).list;
            if (typeof listFn !== 'function') return;
            // info 新版 filesystem 类提供者按 options.cwd 决定扫描的项目根，必须显式传入
            const listOptions = {
              cwd: skillsState.workspaceDirectoryProvider(),
              signal: control.signal,
            };
            const listFnTyped = listFn as (options: unknown) => unknown;
            return Promise.resolve(listFnTyped.call(result, listOptions)).then((items) => {
              // info 提供者可返回候选数组，或带 candidates 的不完整观察对象
              const candidates = Array.isArray(items)
                ? items
                : Array.isArray((items as { candidates?: unknown } | null | undefined)?.candidates)
                  ? ((items as { candidates: unknown[] }).candidates)
                  : undefined;
              if (candidates) {
                clearCollected();
                collect(candidates as CordisSkillDefinitionLike[]);
              }
            });
          })
          .catch((error: unknown) => {
            onWarn(
              `cordis skill provider from plugin "${pluginId}" failed: ${
                error instanceof Error ? error.message : String(error)
              }`,
            );
          });
      } catch (error) {
        onWarn(
          `cordis skill provider from plugin "${pluginId}" failed: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    };

    // info 先按新形态（接收 control 参数）尝试；提供者不接收参数即旧形态
    if (provider.length >= 1) {
      collectFromProviderObject();
    } else {
      void Promise.resolve((provider as () => CordisSkillDefinitionLike[] | Promise<CordisSkillDefinitionLike[]>)())
        .then((items) => {
          if (Array.isArray(items)) collect(items);
        })
        .catch((error: unknown) => {
          onWarn(
            `cordis skill provider from plugin "${pluginId}" failed: ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
        });
    }

    return () => {
      disposed = true;
      // info 卸载即中止提供者的后台任务（下载/轮询等）
      abort.abort();
      clearCollected();
    };
  };

  /**
   * 列出本插件技能
   *
   * @returns 定义数组
   */
  const list = (): CordisSkillDefinitionLike[] => [...local.values()];

  /**
   * 读取本插件技能快照（slug → 定义）
   *
   * @returns 快照对象
   */
  const snapshot = (): Record<string, CordisSkillDefinitionLike> => Object.fromEntries(local.entries());

  /**
   * 按 slug 查找（仅本插件范围）
   *
   * @param slug 技能标识
   * @returns 定义或 undefined
   */
  const get = (slug: string): CordisSkillDefinitionLike | undefined => local.get(normalizeSlug(slug));

  return { register, registerProvider, list, snapshot, get };
}

/**
 * 回收某插件的全部技能（运行时卸载时调用；被遮蔽的候选自动恢复）
 *
 * @param pluginId 插件 id
 */
export function disposeCordisSkills(pluginId: string): void {
  for (const [slug, stack] of [...skills.entries()]) {
    const remaining = stack.filter((record) => record.pluginId !== pluginId);
    if (remaining.length === stack.length) {
      continue;
    }
    if (remaining.length === 0) {
      skills.delete(slug);
    } else {
      skills.set(slug, remaining);
    }
    // info 仍存在候选则由次优先项接管，否则撤销贡献
    unregisterCordisSkill(slug);
    const active = remaining[0];
    if (active) {
      registerCordisSkill({
        pluginId: active.pluginId,
        slug,
        name: active.definition.title ?? slug,
        description: active.definition.description ?? '',
        content: active.definition.content ?? '',
      });
    }
  }
}

/**
 * 清空全部技能表与贡献（运行时整体关闭时调用，避免重启后同名残留）
 */
export function resetCordisSkills(): void {
  skills.clear();
  skillsState.skillOrder = 0;
}
