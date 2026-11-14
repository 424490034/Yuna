/**
 * 远端压缩跨 provider 可回放判定
 *
 * 口径：只有 OpenAI Responses 线路的原生压缩产物是 provider 绑定的不透明载荷；
 * Anthropic 线路与本地摘要都是任意模型可读的摘要文本。尾部的不可回放压缩
 * 记录不应作为折叠边界，应按原消息重新展开（re-expand）。
 */

/** 压缩产物来源身份 */
export interface RemoteCompactionOrigin {
  /** 压缩线路（native=原生压缩 / local-summary=本地摘要） */
  line?: 'native' | 'local-summary';
  /** 产出签名块的 provider */
  provider?: string;
  /** 产出签名块的适配器协议 */
  apiProtocol?: string;
}

/** 读取方身份 */
export interface RemoteCompactionReaderIdentity {
  /** 当前读取模型所属 provider */
  provider: string;
  /** 当前读取模型协议 */
  apiProtocol: string;
}

/** 判断压缩产物是否为 provider 绑定载荷（仅 Responses 原生线路） */
export function isProviderBoundRemoteCompaction(origin: RemoteCompactionOrigin): boolean {
  return origin.line === 'native' && origin.apiProtocol === 'openai-responses';
}

/**
 * 判断读取方能否回放指定压缩产物
 *
 * 非 provider 绑定产物（本地摘要 / Anthropic 原生摘要）任意模型可读；
 * 绑定产物要求同 provider 且读取方仍走 Responses 线路。
 *
 * @param origin 压缩产物来源身份
 * @param reader 读取方身份
 * @returns 可回放为 true
 */
export function canReplayRemoteCompaction(
  origin: RemoteCompactionOrigin,
  reader: RemoteCompactionReaderIdentity,
): boolean {
  if (!isProviderBoundRemoteCompaction(origin)) {
    return true;
  }
  return origin.provider === reader.provider && reader.apiProtocol === 'openai-responses';
}

/**
 * 判断读取方能否回放另一个压缩产出方将写入的产物
 *
 * @param compactor 压缩产出模型身份
 * @param reader 读取方身份
 * @returns 可回放为 true
 */
export function canReplayRemoteCompactionFrom(
  compactor: { provider: string; apiProtocol: string },
  reader: RemoteCompactionReaderIdentity,
): boolean {
  return canReplayRemoteCompaction(
    { line: 'native', provider: compactor.provider, apiProtocol: compactor.apiProtocol },
    reader,
  );
}

/** 压缩边界记录最小形状（入口/边界判定共用） */
export interface TrailCompactionCandidate extends RemoteCompactionOrigin {
  /** entry id */
  id: string;
  /** entry kind */
  kind: string;
}

/**
 * 判断尾部压缩记录是否应重新展开原消息
 *
 * @param input 分支末条记录与当前读取方（读取方缺失时不改变既有行为）
 * @returns 需要 re-expand 为 true
 */
export function shouldReexpandTrailingCompaction(input: {
  /** 分支末条记录 */
  lastEntry?: TrailCompactionCandidate;
  /** 当前读取方身份 */
  reader?: RemoteCompactionReaderIdentity;
}): boolean {
  const { lastEntry, reader } = input;
  if (!lastEntry || !reader || lastEntry.kind !== 'compaction') {
    return false;
  }
  const origin: RemoteCompactionOrigin = {
    ...(lastEntry.line ? { line: lastEntry.line } : {}),
    ...(lastEntry.provider ? { provider: lastEntry.provider } : {}),
    ...(lastEntry.apiProtocol ? { apiProtocol: lastEntry.apiProtocol } : {}),
  };
  return !canReplayRemoteCompaction(origin, reader);
}

/**
 * 规划尾部 re-expand：不可回放的尾部压缩记录从分支中剔除，
 * 使折叠视图保留其原始消息；可回放或非压缩尾巴原样返回。
 *
 * @param input 分支记录（按分支顺序）与当前读取方
 * @returns 剔除后的记录序列与是否发生 re-expand
 */
export function planTrailingReexpand<T extends TrailCompactionCandidate>(input: {
  /** 分支记录（按顺序） */
  entries: readonly T[];
  /** 当前读取方身份 */
  reader?: RemoteCompactionReaderIdentity;
}): { entries: readonly T[]; reexpanded: boolean; droppedEntryId?: string } {
  const lastEntry = input.entries[input.entries.length - 1];
  if (!lastEntry || !shouldReexpandTrailingCompaction({ lastEntry, reader: input.reader })) {
    return { entries: input.entries, reexpanded: false };
  }
  return {
    entries: input.entries.filter((entry) => entry.id !== lastEntry.id),
    reexpanded: true,
    droppedEntryId: lastEntry.id,
  };
}
