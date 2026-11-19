/**
 * capabilityShadowCore — capability 聚合层纯核心（provider 优先级 + 去重 shadow 三态）
 *
 * 三态语义：
 * - key/alias shadow：同名（key 命中）或内容等价（equivalence 命中）时，高优先级条目存活，
 *   低优先级条目标记 `_shadowed`（观测行，不进入存活集）；
 * - suppressed 占 key：被抑制条目仍占据其 dedupe key（防低优先级同 key 条目填充），
 *   但永不存活、也不产生等价 shadow；
 * - equivalence shadow：key 不同但内容等价的条目视为同内容重复，先见者存活、后者 shadow。
 *
 * 另含 disabled 行语义：禁用条目不占 key、不等价遮蔽（不能遮蔽启用存活者），
 * 但被先前启用条目压制时仍标记 `_shadowed`（观测为 no-op 行）。
 * 零运行时依赖，供 MCP 工作区发现等 capability 消费方共享。
 */

/** provider 来源元数据 */
export interface CapabilitySourceMeta {
  /** 来源 provider id */
  providerId: string;
  /** 来源 provider 显示名 */
  providerName: string;
  /** provider 优先级（数值越大越优先） */
  priority: number;
}

/** 带 source 与 shadow 标记的条目 */
export type ShadowedCapabilityItem<T> = T & {
  /** 来源元数据 */
  _source: CapabilitySourceMeta;
  /** 被同名/等价高优先级条目遮蔽时为 true */
  _shadowed?: boolean;
};

/** provider 聚合输入（条目已按 provider 内部顺序给出） */
export interface CapabilityProviderInput<T> {
  /** provider id */
  id: string;
  /** provider 显示名 */
  displayName: string;
  /** provider 优先级（数值越大越优先） */
  priority: number;
  /** 该 provider 贡献的条目 */
  items: readonly T[];
}

/** provider 优先级载体（插序用最小形状） */
export interface PriorityProviderLike {
  /** provider id */
  id: string;
  /** provider 优先级（数值越大越优先） */
  priority: number;
}

/** 聚合结果（存活集 + 观测集） */
export interface CapabilityAggregationResult<T> {
  /** 去重后存活条目（含来源元数据；shadow/suppressed/disabled 不在内） */
  survivors: Array<ShadowedCapabilityItem<T>>;
  /** 被 key/等价遮蔽的观测条目（_shadowed = true） */
  shadowed: Array<ShadowedCapabilityItem<T>>;
  /** 被抑制条目（占据 key 但不存活） */
  suppressed: Array<ShadowedCapabilityItem<T>>;
  /** 禁用观测条目（不占 key 不遮蔽，可被标记 shadowed） */
  disabled: Array<ShadowedCapabilityItem<T>>;
}

/** 聚合可调语义（keyOf 必选，其余可选） */
export interface CapabilityAggregationOptions<T> {
  /** providers 输入列表（聚合按列表顺序消费；优先级插序由 insertProviderByPriority 承担） */
  providers: ReadonlyArray<CapabilityProviderInput<T>>;
  /** 条目 dedupe key（undefined 表示不参与去重） */
  keyOf: (item: T) => string | undefined;
  /** 内容等价判定（等价命中即 equivalence shadow；缺省不启用） */
  equivalent?: (left: T, right: T) => boolean;
  /** 条目抑制判定（返回 true 表示该条目仅占 key 不存活；附 provider 元数据） */
  suppress?: (item: T, source: CapabilitySourceMeta) => boolean;
  /** 条目禁用判定（禁用行不占 key 不遮蔽；附 provider 元数据） */
  isDisabled?: (item: T, source: CapabilitySourceMeta) => boolean;
}

/**
 * provider 优先级插序（最高先插）：找到首个优先级更低的 provider 位置插入其前；
 * 同优先级保持既有序（后插者排同级尾部）；无更低优先级时追加尾部。返回新数组不改原列表。
 *
 * @param providers 现有 provider 列表（已按优先级有序）
 * @param provider 待插入 provider
 * @returns 插序后的新列表
 */
export function insertProviderByPriority<T extends PriorityProviderLike>(
  providers: readonly T[],
  provider: T,
): T[] {
  const next = [...providers];
  const index = next.findIndex((existing) => existing.priority < provider.priority);
  if (index === -1) {
    next.push(provider);
  } else {
    next.splice(index, 0, provider);
  }
  return next;
}

/**
 * capability 条目聚合：按 provider 列表顺序展开条目，执行 key 去重 +
 * suppressed 占 key + 等价 shadow 三态判定，产出存活集与观测集
 *
 * @param options 聚合选项（providers/keyOf 必选，equivalent/suppress/isDisabled 可选）
 * @returns 聚合结果
 */
export function aggregateCapabilityItems<T>(options: CapabilityAggregationOptions<T>): CapabilityAggregationResult<T> {
  // 全量展开条目（按 provider 列表顺序；来源元数据随条目绑定）
  const allItems: Array<ShadowedCapabilityItem<T>> = [];
  for (const provider of options.providers) {
    const source: CapabilitySourceMeta = {
      providerId: provider.id,
      providerName: provider.displayName,
      priority: provider.priority,
    };
    for (const item of provider.items) {
      allItems.push({ ...item, _source: source });
    }
  }

  const seenKeys = new Set<string>();
  const survivors: Array<ShadowedCapabilityItem<T>> = [];
  const shadowed: Array<ShadowedCapabilityItem<T>> = [];
  const suppressed: Array<ShadowedCapabilityItem<T>> = [];
  const disabled: Array<ShadowedCapabilityItem<T>> = [];

  // 判定条目是否与既有存活者内容等价（等价 shadow 的 alias 判定）
  const hasEquivalentSurvivor = (item: T): boolean => {
    if (!options.equivalent) {
      return false;
    }
    return survivors.some((existing) => options.equivalent?.(existing, item) === true);
  };

  for (const item of allItems) {
    const isDisabled = options.isDisabled?.(item, item._source) === true;
    const key = options.keyOf(item);

    // disabled 行：不占 key、不产生等价遮蔽；被先前启用存活者（同名/等价）压制时仅标记观测
    if (isDisabled) {
      const keySeen = key !== undefined && seenKeys.has(key);
      const aliasSeen = !keySeen && hasEquivalentSurvivor(item);
      if (keySeen || aliasSeen) {
        item._shadowed = true;
      }
      disabled.push(item);
      continue;
    }

    // suppressed 条目：仅占 key（防低优先级同名填充），不存活也不产生等价 shadow
    if (options.suppress?.(item, item._source) === true) {
      if (key !== undefined) {
        seenKeys.add(key);
      }
      suppressed.push(item);
      continue;
    }

    // 无 key 条目：不去重直接存活
    if (key === undefined) {
      survivors.push(item);
      continue;
    }

    // key 命中：先见者存活，后者 shadow
    const keySeen = seenKeys.has(key);
    seenKeys.add(key);
    // 等价命中（key 未命中但内容等价）：同内容重复，后者 shadow
    const aliasSeen = !keySeen && hasEquivalentSurvivor(item);
    if (keySeen || aliasSeen) {
      item._shadowed = true;
      shadowed.push(item);
    } else {
      survivors.push(item);
    }
  }

  return { survivors, shadowed, suppressed, disabled };
}

/** MCP 发现条目最小形状（连接事实面） */
export interface McpServerEntryLike {
  /** server 名称 */
  name?: string;
  /** 传输类型 */
  transport: string;
  /** stdio 启动命令 */
  command?: string;
  /** stdio 启动参数 */
  args?: readonly string[];
  /** stdio 环境变量 */
  env?: Readonly<Record<string, string>>;
  /** 远程 server 地址 */
  baseUrl?: string;
  /** 远程 server 请求头 */
  headers?: Readonly<Record<string, string>>;
  /** 来源配置文件（不参与等价判定，仅透传） */
  configPath?: string;
}

/**
 * 判定两条 MCP 发现条目连接内容是否等价（同名去重之外的同内容重复判定）：
 * 传输类型 + 连接目标（stdio 为 command/args/env，远程为 baseUrl/headers）逐项一致即等价；
 * 名称与来源文件不参与判定
 *
 * @param left 左条目
 * @param right 右条目
 * @returns 是否等价
 */
export function isEquivalentMcpServerEntry(left: McpServerEntryLike, right: McpServerEntryLike): boolean {
  if (left.transport !== right.transport) {
    return false;
  }
  if ((left.command ?? '') !== (right.command ?? '')) {
    return false;
  }
  if (JSON.stringify(left.args ?? []) !== JSON.stringify(right.args ?? [])) {
    return false;
  }
  if (JSON.stringify(left.env ?? {}) !== JSON.stringify(right.env ?? {})) {
    return false;
  }
  if ((left.baseUrl ?? '') !== (right.baseUrl ?? '')) {
    return false;
  }
  return JSON.stringify(left.headers ?? {}) === JSON.stringify(right.headers ?? {});
}
