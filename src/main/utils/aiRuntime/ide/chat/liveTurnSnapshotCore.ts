/**
 * liveTurnSnapshotCore — 进行中轮次快照纯逻辑（片段提取 / 分桶合并 / 截断）
 *
 * 纯逻辑无 IO：只负责把主进程推给渲染层的流式事件筛选、校验并累积成可重放片段序列。
 * 累积器按引用就地更新（流式热路径，避免每帧复制数组）；读取时由 store 做快照拷贝。
 *
 * 分桶口径与渲染层一致：带 teamRoleScope 的事件进对应角色域，主聊天不接收团队正文；
 * 带 parentToolCallId 的子代理流不进主聊天。
 */
import type {
  LiveTeamRoleScope,
  LiveTurnFragment,
  LiveTurnRoleSnapshot,
  LiveTurnSnapshot,
} from '../../../../../shared/ide/liveTurn';
import type { ToolRenderDetails } from '../../../../../shared/ide/toolRenderDetails';

/** 单桶可重放片段上限（超出后截断最早片段，防超长会话内存无界增长） */
export const LIVE_TURN_MAX_FRAGMENTS = 2000;

/** 快照内工具文本字段字符上限（工具结果/参数/增量超过后保留头部截断，防大载荷撑爆快照） */
export const LIVE_TURN_TOOL_TEXT_CAP = 16_000;

/** 截断提示后缀 */
const LIVE_TURN_TOOL_TRUNCATE_SUFFIX = '\n…(已截断)';

/** 超长文本保留头部截断（未超限原样返回） */
function capToolText(text: string): string {
  if (text.length <= LIVE_TURN_TOOL_TEXT_CAP) {
    return text;
  }
  return `${text.slice(0, LIVE_TURN_TOOL_TEXT_CAP)}${LIVE_TURN_TOOL_TRUNCATE_SUFFIX}`;
}

/** 深度扫描对象内是否存在超长字符串（提前返回，避免序列化大对象） */
function hasOversizedText(value: unknown, limit: number, depth = 0): boolean {
  if (depth > 8) {
    return false;
  }
  if (typeof value === 'string') {
    return value.length > limit;
  }
  if (!value || typeof value !== 'object') {
    return false;
  }
  if (Array.isArray(value)) {
    return value.some((item) => hasOversizedText(item, limit, depth + 1));
  }
  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (hasOversizedText(record[key], limit, depth + 1)) {
      return true;
    }
  }
  return false;
}

/** 物化片段副本（防后续就地合并改写已读取快照） */
function cloneLiveTurnFragment(fragment: LiveTurnFragment): LiveTurnFragment {
  if (fragment.type === 'tool_result' && fragment.displayTargets) {
    return { ...fragment, displayTargets: [...fragment.displayTargets] };
  }
  return { ...fragment };
}

/** 角色域桶（就地更新） */
export interface LiveTurnRoleAccumulator {
  /** 角色域 */
  scope: LiveTeamRoleScope;
  /** 正文累积 */
  text: string;
  /** 思考累积 */
  thinking: string;
  /** 可重放片段 */
  fragments: LiveTurnFragment[];
  /** 最后更新时刻 */
  updatedAt: number;
}

/** 片段累积器（主聊天桶；就绪更新） */
export interface LiveTurnAccumulator {
  /** 归属线程 */
  threadId: string;
  /** 轮次开始时间戳 */
  startedAt: number;
  /** 首个可见 token 到达时间戳 */
  firstTokenAt: number | null;
  /** 最后更新时刻 */
  updatedAt: number;
  /** 正文累积 */
  text: string;
  /** 思考累积 */
  thinking: string;
  /** 可重放片段 */
  fragments: LiveTurnFragment[];
  /** 角色域桶（key 由 scopeKey 生成） */
  roles: Map<string, LiveTurnRoleAccumulator>;
}

/** 读取对象型载荷（非对象返回 null） */
function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

/** 读取非空字符串（缺省回落空串） */
function readString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/** 读取可空字符串 */
function readOptionalString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

/** 读取字符串数组（非数组或全空返回 undefined） */
function readStringList(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const items = value.filter((item): item is string => typeof item === 'string');
  return items.length > 0 ? items : undefined;
}

/** 读取载荷归属线程（缺失返回空串） */
export function readLiveTurnThreadId(payload: unknown): string {
  const record = asRecord(payload);
  return record ? readString(record.threadId) : '';
}

/** 读取事件类型标识（非对象或缺失返回空串） */
export function readLiveTurnEventType(payload: unknown): string {
  const record = asRecord(payload);
  return record ? readString(record.type) : '';
}

/** 判定事件是否为轮次终态（终态即清除实时快照） */
export function isLiveTurnTerminalEvent(payload: unknown): boolean {
  // info 只认 done：error 事件可能属于被拒绝的重复发送（同线程仍在跑的那一轮），
  // info 由轮次 finally / 中止路径统一清除，避免误清正在累积的快照
  return readLiveTurnEventType(payload) === 'done';
}

/** 判定事件是否为某角色域的终态（成功 done / 失败 error 都结束该专家流） */
export function isLiveTurnRoleTerminalEvent(payload: unknown): boolean {
  const type = readLiveTurnEventType(payload);
  return type === 'done' || type === 'error';
}

/** 角色域种类白名单判定 */
function readRoleKind(value: unknown): LiveTeamRoleScope['teamRoleKind'] | null {
  return value === 'specialist' || value === 'reviewer' || value === 'lead' ? value : null;
}

/** 角色域类型白名单判定 */
function readRoleType(value: unknown): LiveTeamRoleScope['teamRoleType'] {
  return value === 'team_lead' ||
    value === 'frontend' ||
    value === 'backend' ||
    value === 'qa' ||
    value === 'reviewer' ||
    value === 'custom'
    ? value
    : 'custom';
}

/**
 * 读取事件的角色域（团队流式事件带 teamRoleScope；主聊天/子代理返回 null）。
 * @param payload 事件载荷
 */
export function readLiveTurnScope(payload: unknown): LiveTeamRoleScope | null {
  const record = asRecord(payload);
  if (!record) {
    return null;
  }
  const raw = asRecord(record.teamRoleScope);
  if (!raw) {
    return null;
  }
  const teamRoleKind = readRoleKind(raw.teamRoleKind);
  const teamTaskId = readString(raw.teamTaskId);
  if (!teamRoleKind || !teamTaskId) {
    return null;
  }
  return {
    teamTaskId,
    teamExpertId: readString(raw.teamExpertId),
    teamRoleKind,
    teamExpertName: readString(raw.teamExpertName),
    teamRoleType: readRoleType(raw.teamRoleType),
  };
}

/** 角色域桶键（任务 + 专家 + 角色种类三元组唯一） */
export function liveTurnScopeKey(scope: LiveTeamRoleScope): string {
  return `${scope.teamTaskId}\u0000${scope.teamExpertId}\u0000${scope.teamRoleKind}`;
}

/**
 * 把一条流式事件转成可重放片段。
 *
 * 仅收录主聊天轮次的正文/思考/工具类事件；子代理流（parentToolCallId）由侧栏承载，
 * 不进入主聊天快照；其余事件返回 null。
 *
 * @param payload 事件载荷
 * @returns 片段；不收录时返回 null
 */
export function toLiveTurnFragment(payload: unknown): LiveTurnFragment | null {
  const record = asRecord(payload);
  if (!record || typeof record.type !== 'string') {
    return null;
  }
  // info 子代理流不写主聊天块（与渲染层折叠口径一致）
  if (readOptionalString(record.parentToolCallId)) {
    return null;
  }
  switch (record.type) {
    case 'delta': {
      const text = readString(record.text);
      return text ? createDeltaFragment('delta', text) : null;
    }
    case 'thinking_delta': {
      const text = readString(record.text);
      return text ? createDeltaFragment('thinking_delta', text) : null;
    }
    case 'tool_input_delta': {
      const name = readString(record.name);
      const index = typeof record.index === 'number' ? record.index : -1;
      if (!name || index < 0) {
        return null;
      }
      return {
        type: 'tool_input_delta',
        name,
        partialJson: capToolText(readString(record.partialJson)),
        index,
      };
    }
    case 'tool_call': {
      const name = readString(record.name);
      if (!name) {
        return null;
      }
      return {
        type: 'tool_call',
        name,
        args: capToolText(readString(record.args)),
        toolCallId: readString(record.toolCallId),
      };
    }
    case 'tool_result': {
      const name = readString(record.name);
      if (!name) {
        return null;
      }
      const mediaPath = readOptionalString(record.mediaPath);
      const displayTargets = readStringList(record.displayTargets);
      return {
        type: 'tool_result',
        name,
        result: capToolText(readString(record.result)),
        success: record.success !== false,
        toolCallId: readString(record.toolCallId),
        ...(mediaPath ? { mediaPath } : {}),
        ...(displayTargets ? { displayTargets } : {}),
      };
    }
    case 'tool_render_details': {
      const toolCallId = readString(record.toolCallId);
      const details = asRecord(record.details);
      if (!toolCallId || !details) {
        return null;
      }
      // info 渲染细节含大段文本时整体丢弃（快照重放可用工具结果还原，避免大对象反复复制）
      if (hasOversizedText(details, LIVE_TURN_TOOL_TEXT_CAP)) {
        return null;
      }
      const name = readOptionalString(record.name);
      return {
        type: 'tool_render_details',
        toolCallId,
        ...(name ? { name } : {}),
        details: details as unknown as ToolRenderDetails,
      };
    }
    case 'tool_progress': {
      const name = readString(record.name);
      if (!name) {
        return null;
      }
      const detail = readOptionalString(record.detail);
      return {
        type: 'tool_progress',
        name,
        phase: readString(record.phase),
        ...(detail ? { detail: capToolText(detail) } : {}),
      };
    }
    default:
      return null;
  }
}

/** 增量片段内部字符缓冲（避免流式热路径反复字符串拼接） */
interface DeltaFragmentBuffer {
  /** 累积字符块 */
  chunks: string[];
  /** 合并缓存 */
  cached: string | null;
}

/** 增量片段内部缓冲表（键为片段对象；避免在片段上暴露内部字段） */
const deltaFragmentBuffers = new WeakMap<object, DeltaFragmentBuffer>();

/** 创建增量片段（text 为按块合并的访问器，避免 O(n²) 拼接） */
function createDeltaFragment(type: 'delta' | 'thinking_delta', text: string): LiveTurnFragment {
  const buffer: DeltaFragmentBuffer = { chunks: text ? [text] : [], cached: text };
  const fragment = { type } as { type: 'delta' | 'thinking_delta'; text: string };
  Object.defineProperty(fragment, 'text', {
    enumerable: true,
    configurable: true,
    get: () => {
      if (buffer.cached === null) {
        buffer.cached = buffer.chunks.join('');
      }
      return buffer.cached;
    },
  });
  deltaFragmentBuffers.set(fragment, buffer);
  return fragment as LiveTurnFragment;
}

/** 向增量片段追加文本块（仅更新缓存失效与块列表） */
function appendDeltaFragmentText(fragment: LiveTurnFragment, text: string): void {
  if (!text) {
    return;
  }
  const buffer = deltaFragmentBuffers.get(fragment);
  if (!buffer) {
    return;
  }
  buffer.chunks.push(text);
  buffer.cached = null;
}

/** 桶内部字符缓冲表（避免 state.text/thinking 反复拼接） */
interface BucketTextBuffer {
  /** 正文块 */
  textChunks: string[];
  /** 正文缓存 */
  textCache: string | null;
  /** 思考块 */
  thinkingChunks: string[];
  /** 思考缓存 */
  thinkingCache: string | null;
}

/** 桶内部字符缓冲表 */
const bucketTextBuffers = new WeakMap<object, BucketTextBuffer>();

/** 为桶对象挂接按块合并的 text/thinking 访问器 */
function attachBucketTextAccessors<T extends { text: string; thinking: string }>(bucket: T): T {
  const buffer: BucketTextBuffer = {
    textChunks: bucket.text ? [bucket.text] : [],
    textCache: bucket.text,
    thinkingChunks: bucket.thinking ? [bucket.thinking] : [],
    thinkingCache: bucket.thinking,
  };
  bucketTextBuffers.set(bucket, buffer);
  Object.defineProperty(bucket, 'text', {
    enumerable: true,
    configurable: true,
    get: () => {
      if (buffer.textCache === null) {
        buffer.textCache = buffer.textChunks.join('');
      }
      return buffer.textCache;
    },
  });
  Object.defineProperty(bucket, 'thinking', {
    enumerable: true,
    configurable: true,
    get: () => {
      if (buffer.thinkingCache === null) {
        buffer.thinkingCache = buffer.thinkingChunks.join('');
      }
      return buffer.thinkingCache;
    },
  });
  return bucket;
}

/** 创建角色域桶（首帧即可读） */
function createRoleAccumulator(scope: LiveTeamRoleScope, now: number): LiveTurnRoleAccumulator {
  return attachBucketTextAccessors({
    scope,
    text: '',
    thinking: '',
    fragments: [],
    updatedAt: now,
  });
}

/** 创建累积器（首帧即可读，正文/思考为空） */
export function createLiveTurnAccumulator(
  threadId: string,
  startedAt: number,
  now: number,
): LiveTurnAccumulator {
  return attachBucketTextAccessors({
    threadId,
    startedAt,
    firstTokenAt: null,
    updatedAt: now,
    text: '',
    thinking: '',
    fragments: [],
    roles: new Map<string, LiveTurnRoleAccumulator>(),
  });
}

/** 截断超限片段：保留尾部窗口，丢弃最早片段（正文累积已单独保存，不随截断丢失） */
function trimFragments(fragments: LiveTurnFragment[]): void {
  if (fragments.length <= LIVE_TURN_MAX_FRAGMENTS) {
    return;
  }
  fragments.splice(0, fragments.length - LIVE_TURN_MAX_FRAGMENTS);
}

/** 向桶写入正文/思考字符块（按块累加，读取时合并缓存） */
function appendBucketChars(
  bucket: { text: string; thinking: string },
  field: 'text' | 'thinking',
  text: string,
): void {
  if (!text) {
    return;
  }
  const buffer = bucketTextBuffers.get(bucket);
  if (!buffer) {
    return;
  }
  if (field === 'text') {
    buffer.textChunks.push(text);
    buffer.textCache = null;
  } else {
    buffer.thinkingChunks.push(text);
    buffer.thinkingCache = null;
  }
}

/** 把片段转为可增量合并的缓冲片段（增量类携带内部缓冲，其余原样返回） */
function ensureBufferedFragment(fragment: LiveTurnFragment): LiveTurnFragment {
  if (fragment.type === 'delta' || fragment.type === 'thinking_delta') {
    if (!deltaFragmentBuffers.has(fragment)) {
      return createDeltaFragment(fragment.type, fragment.text);
    }
  }
  return fragment;
}

/** 把片段累加进某个桶（相邻同类增量就地合并） */
function appendToBucket(
  bucket: { text: string; thinking: string; fragments: LiveTurnFragment[] },
  fragment: LiveTurnFragment,
): void {
  if (fragment.type === 'delta') {
    appendBucketChars(bucket, 'text', fragment.text);
  } else if (fragment.type === 'thinking_delta') {
    appendBucketChars(bucket, 'thinking', fragment.text);
  }
  const last = bucket.fragments[bucket.fragments.length - 1];
  if (
    last &&
    (fragment.type === 'delta' || fragment.type === 'thinking_delta') &&
    (last.type === 'delta' || last.type === 'thinking_delta') &&
    last.type === fragment.type
  ) {
    // info 相邻同类增量合并（就地追加块，读取时按需拼接，避免热路径反复字符串复制）
    if (!deltaFragmentBuffers.has(last)) {
      const buffered = createDeltaFragment(last.type, last.text);
      bucket.fragments[bucket.fragments.length - 1] = buffered;
      appendDeltaFragmentText(buffered, fragment.text);
      return;
    }
    appendDeltaFragmentText(last, fragment.text);
    return;
  }
  bucket.fragments.push(ensureBufferedFragment(fragment));
  trimFragments(bucket.fragments);
}

/**
 * 追加一条片段（就地更新累积器）。
 *
 * 带角色域的片段进对应角色桶，主聊天桶不接收；首个可见正文/思考片段记录首 token 时刻。
 *
 * @param state 累积器
 * @param fragment 片段
 * @param now 当前时刻
 * @param scope 角色域（团队事件必传；主聊天缺省）
 * @returns 同一累积器（就地更新）
 */
export function appendLiveTurnFragment(
  state: LiveTurnAccumulator,
  fragment: LiveTurnFragment,
  now: number,
  scope: LiveTeamRoleScope | null = null,
): LiveTurnAccumulator {
  state.updatedAt = now;
  if (scope) {
    const key = liveTurnScopeKey(scope);
    const bucket = state.roles.get(key) ?? createRoleAccumulator(scope, now);
    bucket.updatedAt = now;
    appendToBucket(bucket, fragment);
    state.roles.set(key, bucket);
    return state;
  }
  if (fragment.type === 'delta' || fragment.type === 'thinking_delta') {
    if (state.firstTokenAt === null) {
      state.firstTokenAt = now;
    }
  }
  appendToBucket(state, fragment);
  return state;
}

/** 判定累积器是否已有可重放内容（空轮不参与恢复） */
export function hasLiveTurnContent(state: LiveTurnAccumulator): boolean {
  return (
    state.fragments.length > 0 ||
    state.text.length > 0 ||
    state.thinking.length > 0 ||
    state.roles.size > 0
  );
}

/** 角色桶快照（拷贝片段数组，防调用方改写累积状态） */
function snapshotRole(bucket: LiveTurnRoleAccumulator): LiveTurnRoleSnapshot {
  return {
    scope: { ...bucket.scope },
    text: bucket.text,
    thinking: bucket.thinking,
    fragments: bucket.fragments.map(cloneLiveTurnFragment),
    updatedAt: bucket.updatedAt,
  };
}

/** 构建对外快照（拷贝片段数组与角色桶，防调用方改写累积状态） */
export function snapshotLiveTurn(state: LiveTurnAccumulator): LiveTurnSnapshot {
  const roles = [...state.roles.values()]
    .sort((a, b) => a.updatedAt - b.updatedAt)
    .map(snapshotRole);
  return {
    threadId: state.threadId,
    startedAt: state.startedAt,
    firstTokenAt: state.firstTokenAt,
    updatedAt: state.updatedAt,
    text: state.text,
    thinking: state.thinking,
    fragments: state.fragments.map(cloneLiveTurnFragment),
    roles,
  };
}
