// info Async 抓包核心服务（CDP Network 域捕获）
// info 依据渲染层 browser:syncState 上报的 guestBindings 定位各标签页 webContents，
// info 抓包启动后逐个 attach Debugger 并监听 Network 事件，请求记录按宿主维度存内存

import { app, webContents } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import Store from 'electron-store';
import { StoreStorageKey } from '../../../../consts';

/** 请求记录存储上限（超过后淘汰最旧记录） */
const MAX_REQUESTS = 3000;
/** hook 事件存储上限 */
const MAX_HOOK_EVENTS = 1000;
/** 单个 body 存储字符上限（超出截断） */
const MAX_BODY_CHARS = 200_000;
/** 导出时懒取响应体的最大条数 */
const MAX_EXPORT_BODY_FETCH = 30;
/** AI 分析记录存储上限（超过后淘汰最旧记录） */
const MAX_ANALYSIS_RECORDS = 100;

/** 浏览器抓包 AI 分析记录（元数据；分析正文由宿主 agent 会话承载） */
interface CaptureAnalysisRecord {
  id: string;
  threadId: string;
  mode: string;
  title: string;
  sourceUrl: string;
  createdAt: number;
}

/** AI 分析记录 electron-store（渲染层「最近分析」列表持久化） */
const analysisStore = new Store<Record<string, unknown>>({
  name: 'yuna-browser-analysis',
});

/** 读取分析记录列表（降序） */
function readAnalysisRecords(): CaptureAnalysisRecord[] {
  const raw = analysisStore.get(StoreStorageKey.YunaBrowserAnalysisStore) as
    | CaptureAnalysisRecord[]
    | undefined;
  const list = Array.isArray(raw) ? raw : [];
  return list
    .filter((r) => r && typeof r.id === 'string' && typeof r.threadId === 'string')
    .sort((a, b) => b.createdAt - a.createdAt);
}

/** 写入分析记录列表 */
function writeAnalysisRecords(records: CaptureAnalysisRecord[]): void {
  analysisStore.set(
    StoreStorageKey.YunaBrowserAnalysisStore,
    records.slice(0, MAX_ANALYSIS_RECORDS),
  );
}

/** CDP 请求记录（内存态，含 body 原文） */
interface CaptureRequestRecord {
  /** 全局唯一 id（`${wcId}:${cdpRequestId}`） */
  id: string;
  /** 展示用自增序号 */
  seq: number;
  /** 所属标签页 id */
  tabId: string;
  /** CDP 请求 id（取响应体时使用） */
  cdpRequestId: string;
  /** webContents id */
  wcId: number;
  url: string;
  method: string;
  status: number | null;
  mimeType: string | null;
  resourceType: string | null;
  requestHeaders: Record<string, string>;
  responseHeaders: Record<string, string>;
  requestBody: string | null;
  requestBodyTruncated: boolean;
  responseBody: string | null;
  responseBodyTruncated: boolean;
  responseBodyOmittedReason: string | null;
  startedAt: number;
  startTimeMonotonic: number;
  durationMs: number | null;
  finished: boolean;
  errorText: string | null;
  /** 记录来源：browser=内置浏览器 CDP；proxy=MITM 代理外部请求 */
  source: 'browser' | 'proxy';
}

/** 页面 Hook 事件记录 */
interface CaptureHookEventRecord {
  id: string;
  seq: number;
  tabId: string;
  ts: number;
  url: string;
  category: string;
  label: string;
  args: string;
  result: string | null;
  stack: string;
}

/** 页面 Storage 快照记录 */
interface CaptureStorageRecord {
  id: string;
  tabId: string;
  host: string;
  url: string;
  ts: number;
  cookies: string;
  localStorage: Array<{ key: string; value: string }>;
  sessionStorage: Array<{ key: string; value: string }>;
}

/** 调试器绑定信息 */
interface DebuggerBinding {
  tabId: string;
  wcId: number;
  lastError: string | null;
}

/** 单宿主抓包状态 */
interface HostCaptureState {
  active: boolean;
  /** 最近一次 start 的时间戳（状态摘要 startedAt 下发） */
  startedAt: number | null;
  seq: number;
  hookSeq: number;
  requests: Map<string, CaptureRequestRecord>;
  requestOrder: string[];
  hooks: CaptureHookEventRecord[];
  storages: Map<string, CaptureStorageRecord>;
  /** 标签页 → webContents 绑定（syncState 全量刷新） */
  guestBindings: Map<string, number>;
  /** 已附加调试器的绑定 */
  debuggers: Map<number, DebuggerBinding>;
  /** 调试器意外分离的错误记录（wcId → 错误文案，供 tabs 摘要展示） */
  detachErrors: Map<number, string>;
}

/** 按宿主维度隔离的抓包状态 */
const stateByHost = new Map<string, HostCaptureState>();

/** 归一化请求头对象 */
const normalizeHeaders = (raw: unknown): Record<string, string> => {
  const out: Record<string, string> = {};
  if (raw && typeof raw === 'object') {
    for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
      out[key] = typeof value === 'string' ? value : String(value ?? '');
    }
  }
  return out;
};

/** 截断超长文本并返回是否截断 */
const truncateBody = (body: string | null | undefined): { text: string | null; truncated: boolean } => {
  if (typeof body !== 'string' || body.length === 0) {
    return { text: null, truncated: false };
  }
  if (body.length <= MAX_BODY_CHARS) {
    return { text: body, truncated: false };
  }
  return { text: body.slice(0, MAX_BODY_CHARS), truncated: true };
};

/** 获取或初始化宿主抓包状态 */
const ensureState = (hostKey: string): HostCaptureState => {
  let state = stateByHost.get(hostKey);
  if (!state) {
    state = {
      active: false,
      startedAt: null,
      seq: 0,
      hookSeq: 0,
      requests: new Map(),
      requestOrder: [],
      hooks: [],
      storages: new Map(),
      guestBindings: new Map(),
      debuggers: new Map(),
      detachErrors: new Map(),
    };
    stateByHost.set(hostKey, state);
  }
  return state;
};

/** 淘汰最旧请求记录（超出存储上限时） */
const evictOldestIfNeeded = (state: HostCaptureState): void => {
  while (state.requestOrder.length > MAX_REQUESTS) {
    const oldest = state.requestOrder.shift();
    if (oldest) {
      state.requests.delete(oldest);
    }
  }
};

/** 处理 CDP 调试器消息（Network 域） */
const handleDebuggerMessage = (
  state: HostCaptureState,
  binding: DebuggerBinding,
  method: string,
  params: Record<string, unknown>,
): void => {
  const requestId = typeof params.requestId === 'string' ? params.requestId : '';
  if (!requestId) {
    return;
  }
  const recordId = `${binding.wcId}:${requestId}`;

  if (method === 'Network.requestWillBeSent') {
    const request = (params.request ?? {}) as Record<string, unknown>;
    state.seq += 1;
    const redirectResponse = params.redirectResponse as Record<string, unknown> | undefined;
    const existing = state.requests.get(recordId);
    // info 重定向：沿用原记录，仅更新重定向响应信息
    if (existing && redirectResponse) {
      existing.status = Number(redirectResponse.status) || null;
      existing.responseHeaders = normalizeHeaders(redirectResponse.headers);
      existing.mimeType = typeof redirectResponse.mimeType === 'string' ? redirectResponse.mimeType : existing.mimeType;
      return;
    }
    const body = truncateBody(typeof request.postData === 'string' ? request.postData : null);
    const record: CaptureRequestRecord = {
      id: recordId,
      seq: state.seq,
      tabId: binding.tabId,
      cdpRequestId: requestId,
      wcId: binding.wcId,
      url: typeof request.url === 'string' ? request.url : '',
      method: typeof request.method === 'string' ? request.method : 'GET',
      status: null,
      mimeType: null,
      resourceType: typeof params.type === 'string' ? params.type : null,
      requestHeaders: normalizeHeaders(request.headers),
      responseHeaders: {},
      requestBody: body.text,
      requestBodyTruncated: body.truncated,
      responseBody: null,
      responseBodyTruncated: false,
      responseBodyOmittedReason: null,
      startedAt: Date.now(),
      startTimeMonotonic: Number(params.timestamp) || 0,
      durationMs: null,
      finished: false,
      errorText: null,
      source: 'browser',
    };
    state.requests.set(recordId, record);
    state.requestOrder.push(recordId);
    evictOldestIfNeeded(state);
    return;
  }

  const record = state.requests.get(recordId);
  if (!record) {
    return;
  }

  if (method === 'Network.responseReceived') {
    const response = (params.response ?? {}) as Record<string, unknown>;
    record.status = Number(response.status) || null;
    record.responseHeaders = normalizeHeaders(response.headers);
    record.mimeType = typeof response.mimeType === 'string' ? response.mimeType : record.mimeType;
    if (!record.resourceType && typeof params.type === 'string') {
      record.resourceType = params.type;
    }
    return;
  }

  if (method === 'Network.loadingFinished') {
    const end = Number(params.timestamp) || 0;
    record.finished = true;
    record.durationMs = end > 0 && record.startTimeMonotonic > 0 ? Math.round((end - record.startTimeMonotonic) * 1000) : null;
    return;
  }

  if (method === 'Network.loadingFailed') {
    record.finished = true;
    record.errorText = typeof params.errorText === 'string' ? params.errorText : 'failed';
    if (params.canceled === true) {
      record.responseBodyOmittedReason = 'canceled';
    }
  }
};

/** 向指定 webContents 附加 CDP 调试器 */
const attachDebugger = (state: HostCaptureState, binding: DebuggerBinding): void => {
  const wc = webContents.fromId(binding.wcId);
  if (!wc || wc.isDestroyed()) {
    binding.lastError = 'webContents-gone';
    return;
  }
  try {
    const dbg = wc.debugger;
    if (!dbg.isAttached()) {
      dbg.attach('1.3');
      dbg.sendCommand('Network.enable', { maxPostDataSize: 1_000_000 });
    }
    const listener = (_event: unknown, method: string, params: Record<string, unknown>): void => {
      handleDebuggerMessage(state, binding, method, params ?? {});
    };
    dbg.on('message', listener);
    dbg.on('detach', () => {
      dbg.removeListener('message', listener);
      state.debuggers.delete(binding.wcId);
      if (state.active) {
        state.detachErrors.set(binding.wcId, 'debugger-detached');
      }
    });
    binding.lastError = null;
    state.detachErrors.delete(binding.wcId);
    state.debuggers.set(binding.wcId, binding);
  } catch (error) {
    binding.lastError = `attach-failed: ${(error as Error).message}`;
  }
};

/** 分离全部调试器（detach 事件处理器会自行清理监听与绑定表） */
const detachAll = (state: HostCaptureState): void => {
  for (const binding of state.debuggers.values()) {
    try {
      const wc = webContents.fromId(binding.wcId);
      if (wc && !wc.isDestroyed() && wc.debugger.isAttached()) {
        wc.debugger.detach();
      }
    } catch {
      /* ignore */
    }
  }
  state.debuggers.clear();
};

/** 计算抓包状态摘要（对齐渲染层 normalizeBrowserCaptureUiState 期望形状） */
const buildUiState = (state: HostCaptureState) => {
  const pending = Array.from(state.requests.values()).filter((item) => !item.finished).length;
  const storageHosts = new Set<string>();
  for (const snapshot of state.storages.values()) {
    if (snapshot.host) {
      storageHosts.add(snapshot.host);
    }
  }
  const tabs: Array<{ tabId: string; attached: boolean; lastError: string | null }> = [];
  for (const [tabId, wcId] of state.guestBindings.entries()) {
    const binding = state.debuggers.get(wcId);
    tabs.push({
      tabId,
      attached: !!binding,
      lastError: binding?.lastError ?? state.detachErrors.get(wcId) ?? null,
    });
  }
  // info 动态状态说明（对齐上游两条规则：已武装无标签 / 已停止请求仍在）
  let note: string | undefined;
  if (state.active && tabs.length === 0) {
    note = 'Capture is armed, but no live built-in browser tabs are registered yet.';
  } else if (!state.active && state.requests.size > 0) {
    note = 'Capture is stopped. Stored requests remain available until cleared.';
  }
  return {
    capturing: state.active,
    startedAt: state.startedAt ?? undefined,
    requestCount: state.requests.size,
    pendingRequestCount: pending,
    hookEventCount: state.hooks.length,
    storageHostCount: storageHosts.size,
    tabs,
    note,
  };
};

/** 请求记录 → 渲染层摘要形状 */
const toSummary = (record: CaptureRequestRecord) => ({
  id: record.id,
  seq: record.seq,
  tabId: record.tabId,
  source: record.source,
  method: record.method,
  url: record.url,
  status: record.status,
  contentType: record.mimeType,
  resourceType: record.resourceType,
  startedAt: record.startedAt,
  durationMs: record.durationMs,
  hasRequestBody: !!record.requestBody,
  requestBodyTruncated: record.requestBodyTruncated,
  hasResponseBody: record.finished && !record.errorText && (record.status ?? 0) > 0,
  responseBodyTruncated: record.responseBodyTruncated,
  responseBodyOmittedReason: record.responseBodyOmittedReason,
  errorText: record.errorText,
});

/** 请求记录 → 渲染层详情形状（含 body） */
const toDetail = (record: CaptureRequestRecord) => ({
  ...toSummary(record),
  requestHeaders: record.requestHeaders,
  requestBody: record.requestBody,
  responseHeaders: record.responseHeaders,
  responseBody: record.responseBody,
});

/** 列表/导出共用过滤器 */
const matchFilters = (
  record: CaptureRequestRecord,
  filters: { query?: string; statusGroup?: string; source?: string; method?: string; resourceType?: string },
): boolean => {
  if (filters.query && !record.url.toLowerCase().includes(filters.query.toLowerCase())) {
    return false;
  }
  // info 来源过滤：browser=仅浏览器 CDP 记录；proxy=仅 MITM 代理外部请求；缺省=全部
  if (filters.source === 'browser' && record.source !== 'browser') {
    return false;
  }
  if (filters.source === 'proxy' && record.source !== 'proxy') {
    return false;
  }
  if (filters.method && record.method.toUpperCase() !== filters.method.toUpperCase()) {
    return false;
  }
  if (filters.resourceType && (record.resourceType ?? '').toLowerCase() !== filters.resourceType.toLowerCase()) {
    return false;
  }
  if (filters.statusGroup) {
    const group = filters.statusGroup.toLowerCase();
    if (group === 'failed' || group === 'error') {
      if (!record.errorText) return false;
    } else if (group === 'pending') {
      if (record.finished) return false;
    } else if (/^\dxx$/.test(group)) {
      const prefix = group[0];
      if (!record.status || String(Math.floor(record.status / 100)) !== prefix) return false;
    }
  }
  return true;
};

/** 懒取响应体（详情/导出场景） */
const fetchResponseBody = async (
  state: HostCaptureState,
  record: CaptureRequestRecord,
): Promise<void> => {
  if (record.responseBody !== null || !record.finished || record.errorText) {
    return;
  }
  try {
    const wc = webContents.fromId(record.wcId);
    const binding = state.debuggers.get(record.wcId);
    if (!wc || wc.isDestroyed() || !binding || !wc.debugger.isAttached()) {
      record.responseBodyOmittedReason = 'debugger-detached';
      return;
    }
    const result = (await wc.debugger.sendCommand('Network.getResponseBody', {
      requestId: record.cdpRequestId,
    })) as { body?: string; base64Encoded?: boolean };
    if (typeof result.body !== 'string') {
      record.responseBodyOmittedReason = 'body-unavailable';
      return;
    }
    if (result.base64Encoded === true) {
      record.responseBodyOmittedReason = 'binary';
      return;
    }
    const body = truncateBody(result.body);
    record.responseBody = body.text;
    record.responseBodyTruncated = body.truncated;
  } catch {
    record.responseBodyOmittedReason = 'body-unavailable';
  }
};

/** 抓包会话快照存储目录 */
const sessionsDir = (): string => {
  const dir = path.join(app.getPath('userData'), 'yuna-browser-capture-sessions');
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
};

/** MITM 代理当前归属宿主（单宿主模型：最近一次启动代理的宿主） */
let currentProxyHostKey: string | null = null;

/** body/Buffer → 存储字符串（截断语义与 CDP 记录一致） */
const toBodyString = (raw: unknown): { text: string | null; truncated: boolean } => {
  if (raw == null) {
    return { text: null, truncated: false };
  }
  const text = typeof raw === 'string' ? raw : Buffer.isBuffer(raw) ? raw.toString('utf8') : String(raw);
  return truncateBody(text);
};

/**
 * 接收 MITM 代理捕获的外部请求（source='proxy'，tabId 固定 external-device）
 * 与 CDP 捕获共用同一宿主存储，供列表/详情/导出统一消费
 */
export const addExternalProxyRequest = (
  hostKey: string,
  record: Record<string, unknown>,
): void => {
  const state = ensureState(hostKey);
  const requestHeaders = normalizeHeaders(record.requestHeaders);
  const responseHeaders = normalizeHeaders(record.responseHeaders);
  const reqBody = toBodyString(record.requestBody);
  const resBody = toBodyString(record.responseBody);
  state.seq += 1;
  const id = `proxy:${randomUUID()}`;
  const stored: CaptureRequestRecord = {
    id,
    seq: state.seq,
    tabId: 'external-device',
    cdpRequestId: '',
    wcId: -1,
    url: typeof record.url === 'string' ? record.url : '',
    method: typeof record.method === 'string' ? record.method : 'GET',
    status: typeof record.status === 'number' ? record.status : null,
    mimeType: null,
    resourceType: typeof record.resourceType === 'string' ? record.resourceType : 'proxy',
    requestHeaders,
    responseHeaders,
    requestBody: reqBody.text,
    requestBodyTruncated: record.requestBodyTruncated === true || reqBody.truncated,
    responseBody: resBody.text,
    responseBodyTruncated: record.responseBodyTruncated === true || resBody.truncated,
    responseBodyOmittedReason:
      typeof record.responseBodyOmittedReason === 'string' ? record.responseBodyOmittedReason : null,
    startedAt: typeof record.startedAt === 'number' ? record.startedAt : Date.now(),
    startTimeMonotonic: 0,
    durationMs: typeof record.durationMs === 'number' ? record.durationMs : null,
    finished: true,
    errorText: typeof record.errorText === 'string' ? record.errorText : null,
    source: 'proxy',
  };
  state.requests.set(id, stored);
  state.requestOrder.push(id);
  evictOldestIfNeeded(state);
};

/**
 * 解析会话快照文件路径（安全校验：id 仅允许纯数字时间戳，且解析后必须落在会话目录内）
 * @returns 合法文件路径；非法或不存在时返回 null
 */
const resolveSessionFile = (rawId: unknown): string | null => {
  if (typeof rawId !== 'string' || !/^\d+$/.test(rawId)) {
    return null;
  }
  const dir = sessionsDir();
  const file = path.resolve(dir, `${rawId}.json`);
  if (!file.startsWith(path.resolve(dir) + path.sep)) {
    return null;
  }
  return fs.existsSync(file) ? file : null;
};

/** 抓包核心动作分发（对齐 asyncShellMock browserCapture:* 通道契约） */
export const handleCaptureAction = async (
  hostKey: string,
  action: string,
  payload: Record<string, unknown>,
): Promise<unknown> => {
  const state = ensureState(hostKey);

  switch (action) {
    case 'syncState': {
      // info 渲染层全量上报标签页 → webContents 绑定，作为附加调试器的依据
      const bindings = Array.isArray(payload.guestBindings) ? payload.guestBindings : [];
      state.guestBindings.clear();
      for (const raw of bindings) {
        const row = raw as { tabId?: unknown; webContentsId?: unknown };
        const tabId = typeof row?.tabId === 'string' ? row.tabId : '';
        const wcId = Number(row?.webContentsId);
        if (tabId && Number.isInteger(wcId) && wcId > 0) {
          state.guestBindings.set(tabId, wcId);
        }
      }
      // info 抓包进行中时补挂新出现的标签页
      if (state.active) {
        for (const [tabId, wcId] of state.guestBindings.entries()) {
          if (!state.debuggers.has(wcId)) {
            attachDebugger(state, { tabId, wcId, lastError: null });
          }
        }
      }
      return { ok: true };
    }

    case 'start': {
      if (payload.clear !== false) {
        state.requests.clear();
        state.requestOrder = [];
        state.hooks = [];
        state.storages.clear();
      }
      state.active = true;
      // info 记录本轮抓包开始时间（状态摘要下发）
      state.startedAt = Date.now();
      for (const [tabId, wcId] of state.guestBindings.entries()) {
        if (!state.debuggers.has(wcId)) {
          attachDebugger(state, { tabId, wcId, lastError: null });
        }
      }
      return { ok: true, state: buildUiState(state) };
    }

    case 'stop': {
      state.active = false;
      detachAll(state);
      return { ok: true, state: buildUiState(state) };
    }

    case 'clear': {
      state.requests.clear();
      state.requestOrder = [];
      state.hooks = [];
      state.storages.clear();
      return { ok: true, state: buildUiState(state) };
    }

    case 'getState':
      return { ok: true, state: buildUiState(state) };

    case 'listRequests': {
      const filters = {
        query: typeof payload.query === 'string' ? payload.query : undefined,
        statusGroup: typeof payload.statusGroup === 'string' ? payload.statusGroup : undefined,
        source: typeof payload.source === 'string' ? payload.source : undefined,
        method: typeof payload.method === 'string' ? payload.method : undefined,
        resourceType: typeof payload.resourceType === 'string' ? payload.resourceType : undefined,
      };
      const offset = Math.max(0, Number(payload.offset) || 0);
      const limit = Math.max(1, Number(payload.limit) || 50);
      const matched = Array.from(state.requests.values())
        .filter((item) => matchFilters(item, filters))
        .sort((a, b) => b.startedAt - a.startedAt);
      return {
        ok: true,
        result: {
          total: matched.length,
          offset,
          limit,
          items: matched.slice(offset, offset + limit).map(toSummary),
        },
      };
    }

    case 'getRequest': {
      const id = typeof payload.requestId === 'string' ? payload.requestId : '';
      const record = state.requests.get(id);
      if (!record) {
        return { ok: false, error: 'request-not-found' };
      }
      await fetchResponseBody(state, record);
      return { ok: true, request: toDetail(record) };
    }

    case 'exportRequests': {
      // info 渲染层勾选部分请求时传 requestIds，优先按 id 精确导出
      const requestedIds = Array.isArray(payload.requestIds)
        ? payload.requestIds.filter((item): item is string => typeof item === 'string')
        : null;
      let matched: CaptureRequestRecord[];
      if (requestedIds) {
        matched = requestedIds
          .map((id) => state.requests.get(id))
          .filter((item): item is CaptureRequestRecord => !!item)
          .sort((a, b) => b.startedAt - a.startedAt);
      } else {
        const filters = {
          query: typeof payload.query === 'string' ? payload.query : undefined,
          statusGroup: typeof payload.statusGroup === 'string' ? payload.statusGroup : undefined,
          source: typeof payload.source === 'string' ? payload.source : undefined,
          method: typeof payload.method === 'string' ? payload.method : undefined,
          resourceType: typeof payload.resourceType === 'string' ? payload.resourceType : undefined,
        };
        const offset = Math.max(0, Number(payload.offset) || 0);
        const limit = Math.max(1, Number(payload.limit) || 500);
        matched = Array.from(state.requests.values())
          .filter((item) => matchFilters(item, filters))
          .sort((a, b) => b.startedAt - a.startedAt)
          .slice(offset, offset + limit);
      }
      // info 导出时懒取部分响应体（有上限，避免长时间阻塞）
      let fetched = 0;
      for (const record of matched) {
        if (record.responseBody !== null) {
          continue;
        }
        if (fetched >= MAX_EXPORT_BODY_FETCH) {
          record.responseBodyOmittedReason = record.responseBodyOmittedReason ?? 'export-limit';
          continue;
        }
        if (record.finished && !record.errorText && (record.status ?? 0) > 0) {
          await fetchResponseBody(state, record);
          fetched += 1;
        }
      }
      return { ok: true, requests: matched.map(toDetail) };
    }

    case 'hookIngest': {
      const tabId = typeof payload.tabId === 'string' ? payload.tabId : '';
      const events = Array.isArray(payload.events) ? payload.events : [];
      for (const raw of events) {
        const row = (raw ?? {}) as Record<string, unknown>;
        state.hookSeq += 1;
        state.hooks.push({
          id: randomUUID(),
          seq: state.hookSeq,
          tabId,
          ts: Date.now(),
          url: typeof row.url === 'string' ? row.url : '',
          category: typeof row.category === 'string' ? row.category : 'unknown',
          label: typeof row.label === 'string' ? row.label : 'event',
          args: typeof row.args === 'string' ? row.args : '',
          result: typeof row.result === 'string' ? row.result : null,
          stack: typeof row.stack === 'string' ? row.stack : '',
        });
      }
      if (state.hooks.length > MAX_HOOK_EVENTS) {
        state.hooks.splice(0, state.hooks.length - MAX_HOOK_EVENTS);
      }
      return { ok: true };
    }

    case 'hookList': {
      const offset = Math.max(0, Number(payload.offset) || 0);
      const limit = Math.max(1, Number(payload.limit) || 200);
      const category = typeof payload.category === 'string' && payload.category ? payload.category : null;
      const query = typeof payload.query === 'string' ? payload.query.toLowerCase() : '';
      const matched = state.hooks
        .filter((item) => (!category || item.category === category))
        .filter((item) => !query || item.url.toLowerCase().includes(query) || item.label.toLowerCase().includes(query));
      return {
        ok: true,
        result: {
          total: matched.length,
          items: matched.slice(offset, offset + limit),
        },
      };
    }

    case 'storageIngest': {
      const tabId = typeof payload.tabId === 'string' ? payload.tabId : '';
      const snapshot = (payload.snapshot ?? {}) as Record<string, unknown>;
      const toEntries = (raw: unknown): Array<{ key: string; value: string }> =>
        Array.isArray(raw)
          ? raw
              .map((item) => {
                const row = (item ?? {}) as Record<string, unknown>;
                return { key: String(row.key ?? ''), value: String(row.value ?? '') };
              })
              .filter((item) => item.key)
          : [];
      state.storages.set(tabId, {
        id: `storage:${tabId}`,
        tabId,
        host: typeof snapshot.host === 'string' ? snapshot.host : '',
        url: typeof snapshot.url === 'string' ? snapshot.url : '',
        ts: Date.now(),
        cookies: typeof snapshot.cookies === 'string' ? snapshot.cookies : '',
        localStorage: toEntries(snapshot.localStorage),
        sessionStorage: toEntries(snapshot.sessionStorage),
      });
      return { ok: true };
    }

    case 'storageList':
      return { ok: true, snapshots: Array.from(state.storages.values()) };

    case 'sessionsSave': {
      // info id 提供时更新既有会话文件（对齐上游 sessionsSave 契约）；缺省新建
      const existingId = typeof payload.id === 'string' && payload.id.trim() ? payload.id.trim() : '';
      if (existingId) {
        const existingPath = path.join(sessionsDir(), `${existingId}.json`);
        if (!fs.existsSync(existingPath)) {
          return { ok: false, error: 'not-found' };
        }
        try {
          const raw = JSON.parse(fs.readFileSync(existingPath, 'utf8')) as Record<string, unknown>;
          const updated = {
            ...raw,
            name:
              typeof payload.name === 'string' && payload.name.trim()
                ? payload.name.trim()
                : String(raw.name ?? 'Capture'),
            note: typeof payload.note === 'string' ? payload.note : raw.note ?? null,
            updatedAt: Date.now(),
            requests: Array.from(state.requests.values()).map(toDetail),
            hooks: state.hooks,
            storages: Array.from(state.storages.values()),
          };
          await fs.promises.writeFile(existingPath, JSON.stringify(updated), 'utf8');
          return { ok: true, session: { id: existingId, name: updated.name } };
        } catch (error) {
          return { ok: false, error: `save-failed: ${(error as Error).message}` };
        }
      }
      const name =
        typeof payload.name === 'string' && payload.name.trim() ? payload.name.trim() : 'Capture';
      const createdAt = Date.now();
      const snapshot = {
        id: String(createdAt),
        name,
        createdAt,
        updatedAt: createdAt,
        note: typeof payload.note === 'string' ? payload.note : null,
        requests: Array.from(state.requests.values()).map(toDetail),
        hooks: state.hooks,
        storages: Array.from(state.storages.values()),
      };
      await fs.promises.writeFile(
        path.join(sessionsDir(), `${createdAt}.json`),
        JSON.stringify(snapshot),
        'utf8',
      );
      return { ok: true, session: { id: snapshot.id, name: snapshot.name } };
    }

    case 'sessionsRename': {
      // info 对齐上游 sessionsRename：更新既有会话文件名与备注
      const renameId = typeof payload.id === 'string' ? payload.id.trim() : '';
      const renameName = typeof payload.name === 'string' ? payload.name.trim() : '';
      if (!renameId || !renameName) {
        return { ok: false, error: 'invalid-args' };
      }
      const renamePath = path.join(sessionsDir(), `${renameId}.json`);
      if (!fs.existsSync(renamePath)) {
        return { ok: false, error: 'not-found' };
      }
      try {
        const raw = JSON.parse(fs.readFileSync(renamePath, 'utf8')) as Record<string, unknown>;
        raw.name = renameName;
        raw.note = typeof payload.note === 'string' ? payload.note : raw.note ?? null;
        raw.updatedAt = Date.now();
        await fs.promises.writeFile(renamePath, JSON.stringify(raw), 'utf8');
        return { ok: true };
      } catch (error) {
        return { ok: false, error: `rename-failed: ${(error as Error).message}` };
      }
    }

    case 'sessionsList': {
      const dir = sessionsDir();
      const sessions: Array<Record<string, unknown>> = [];
      for (const file of fs.readdirSync(dir)) {
        if (!file.endsWith('.json')) {
          continue;
        }
        try {
          const raw = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')) as Record<string, unknown>;
          sessions.push({
            id: String(raw.id ?? file.replace(/\.json$/, '')),
            name: raw.name,
            createdAt: Number(raw.createdAt) || 0,
            updatedAt: Number(raw.updatedAt) || 0,
            requestCount: Array.isArray(raw.requests) ? raw.requests.length : 0,
            hookEventCount: Array.isArray(raw.hooks) ? raw.hooks.length : 0,
            storageHostCount: Array.isArray(raw.storages) ? raw.storages.length : 0,
            note: raw.note,
          });
        } catch {
          /* 跳过损坏的会话文件 */
        }
      }
      sessions.sort((a, b) => Number(b.createdAt) - Number(a.createdAt));
      return { ok: true, sessions };
    }

    case 'sessionsLoad': {
      const id = typeof payload.id === 'string' ? payload.id : '';
      const file = path.join(sessionsDir(), `${id}.json`);
      if (!id || !fs.existsSync(file)) {
        return { ok: false, error: 'session-not-found' };
      }
      try {
        const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as {
          requests?: Array<Record<string, unknown>>;
          hooks?: CaptureHookEventRecord[];
          storages?: CaptureStorageRecord[];
        };
        // info 恢复：重建请求表（seq 沿用快照），hooks/storages 整体还原
        state.requests.clear();
        state.requestOrder = [];
        state.seq = 0;
        for (const row of raw.requests ?? []) {
          const restored = row as unknown as CaptureRequestRecord;
          state.requests.set(restored.id, restored);
          state.requestOrder.push(restored.id);
          state.seq = Math.max(state.seq, restored.seq);
        }
        state.hooks = Array.isArray(raw.hooks) ? raw.hooks : [];
        state.hookSeq = state.hooks.reduce((max, item) => Math.max(max, item.seq), 0);
        state.storages = new Map((raw.storages ?? []).map((item) => [item.tabId, item]));
        return { ok: true, state: buildUiState(state) };
      } catch (error) {
        return { ok: false, error: `session-load-failed: ${(error as Error).message}` };
      }
    }

    case 'sessionsDelete': {
      const file = resolveSessionFile(payload.id);
      if (file) {
        await fs.promises.rm(file);
      }
      return { ok: true };
    }

    // info 代理 MITM 抓包/CA/系统代理能力
    case 'proxyStatus': {
      const { getBrowserCaptureProxyStatus } = await import('../../../aiRuntime/ide/browser/browserMitmProxy');
      return { ok: true, status: getBrowserCaptureProxyStatus() };
    }
    case 'proxyStart': {
      const mitm = await import('../../../aiRuntime/ide/browser/browserMitmProxy');
      currentProxyHostKey = hostKey;
      const status = await mitm.startBrowserCaptureProxy({
        port: typeof payload.port === 'number' ? payload.port : undefined,
        onCaptured: (record) => {
          if (currentProxyHostKey) {
            addExternalProxyRequest(currentProxyHostKey, record as Record<string, unknown>);
          }
        },
      });
      // info 对齐上游 proxyStart 契约：systemProxy=true 启动即开启系统代理（失败不阻断，返回 systemProxyError）
      let systemProxyError: string | undefined;
      if (payload.systemProxy === true && status.running) {
        const { SystemProxy } = await import('../../../aiRuntime/ide/browser/browserSystemProxy');
        const result = await SystemProxy.enable('127.0.0.1', status.port);
        if (result.ok) {
          mitm.setBrowserCaptureProxySystemProxyEnabled(true);
        } else {
          systemProxyError = result.error;
        }
      }
      const refreshed = mitm.getBrowserCaptureProxyStatus();
      return systemProxyError
        ? { ok: true, status: refreshed, systemProxyError }
        : { ok: true, status: refreshed };
    }
    case 'proxyStop': {
      const [mitm, { SystemProxy }] = await Promise.all([
        import('../../../aiRuntime/ide/browser/browserMitmProxy'),
        import('../../../aiRuntime/ide/browser/browserSystemProxy'),
      ]);
      const status = await mitm.stopBrowserCaptureProxy();
      currentProxyHostKey = null;
      if (status.systemProxyEnabled) {
        await SystemProxy.disable();
        mitm.setBrowserCaptureProxySystemProxyEnabled(false);
      }
      return { ok: true, status: mitm.getBrowserCaptureProxyStatus() };
    }
    case 'proxySystemProxyToggle': {
      const [mitm, { SystemProxy }] = await Promise.all([
        import('../../../aiRuntime/ide/browser/browserMitmProxy'),
        import('../../../aiRuntime/ide/browser/browserSystemProxy'),
      ]);
      const before = mitm.getBrowserCaptureProxyStatus();
      if (!before.running) {
        return { ok: false, error: 'proxy-not-running' };
      }
      if (before.systemProxyEnabled) {
        const disabled = await SystemProxy.disable();
        mitm.setBrowserCaptureProxySystemProxyEnabled(false);
        return { ok: disabled.ok, status: mitm.getBrowserCaptureProxyStatus(), systemProxyError: disabled.ok ? undefined : disabled.error };
      }
      const enabled = await SystemProxy.enable(before.primaryAddress, before.port);
      mitm.setBrowserCaptureProxySystemProxyEnabled(enabled.ok);
      return { ok: enabled.ok, status: mitm.getBrowserCaptureProxyStatus(), systemProxyError: enabled.ok ? undefined : enabled.error };
    }
    case 'proxyCaRefresh': {
      const [mitm, { CaInstaller }, { SystemProxy }] = await Promise.all([
        import('../../../aiRuntime/ide/browser/browserMitmProxy'),
        import('../../../aiRuntime/ide/browser/browserCaInstaller'),
        import('../../../aiRuntime/ide/browser/browserSystemProxy'),
      ]);
      const status = mitm.getBrowserCaptureProxyStatus();
      const installed = await CaInstaller.isInstalled(status.caCertPath || undefined);
      mitm.setBrowserCaptureProxyCaInstalled(installed);
      // info 同步探测系统代理启用态（仅查询不修改），避免状态卡长期陈旧
      const systemProxyEnabled = await SystemProxy.isEnabled(status.primaryAddress, status.port);
      return { ok: true, systemProxyEnabled };
    }
    case 'proxyCaInstall': {
      const [mitm, { CaInstaller }] = await Promise.all([
        import('../../../aiRuntime/ide/browser/browserMitmProxy'),
        import('../../../aiRuntime/ide/browser/browserCaInstaller'),
      ]);
      const status = mitm.getBrowserCaptureProxyStatus();
      // info 安装范围：user=当前用户信任库；machine=整机（需管理员权限），渲染层 UI 传 scope
      const scope = payload.scope === 'machine' ? 'machine' : 'user';
      const result = await CaInstaller.install(status.caCertPath, scope);
      if (result.ok) {
        mitm.setBrowserCaptureProxyCaInstalled(true);
      }
      return { ok: result.ok, error: result.ok ? undefined : result.error };
    }
    case 'proxyCaUninstall': {
      const [mitm, { CaInstaller }] = await Promise.all([
        import('../../../aiRuntime/ide/browser/browserMitmProxy'),
        import('../../../aiRuntime/ide/browser/browserCaInstaller'),
      ]);
      const status = mitm.getBrowserCaptureProxyStatus();
      const scope = payload.scope === 'machine' ? 'machine' : 'user';
      const result = await CaInstaller.uninstall(status.caCertPath, scope);
      if (result.ok) {
        mitm.setBrowserCaptureProxyCaInstalled(false);
      }
      return { ok: result.ok, error: result.ok ? undefined : result.error };
    }
    case 'proxyExportCa': {
      const mitm = await import('../../../aiRuntime/ide/browser/browserMitmProxy');
      const ca = mitm.exportBrowserCaptureProxyCa();
      // info 嵌套对象契约（渲染层按 payload.ca.pem 读取，对齐 Async browserHandlers）
      return { ok: true, ca: { pem: ca.pem, fileName: ca.fileName, mimeType: ca.mimeType, path: ca.path } };
    }
    case 'proxyOpenCaPath': {
      const mitm = await import('../../../aiRuntime/ide/browser/browserMitmProxy');
      const ca = mitm.exportBrowserCaptureProxyCa();
      const { shell } = await import('electron');
      shell.showItemInFolder(ca.path);
      return { ok: true };
    }
    case 'proxyCopySnippet': {
      // info 生成带代理与 CA 信任参数的请求片段（curl/wget/python/node/env 五种）
      const mitm = await import('../../../aiRuntime/ide/browser/browserMitmProxy');
      // info 渲染层传 kind（与 Async 契约一致），兼容旧 format 字段
      const format =
        typeof payload.kind === 'string' ? payload.kind : typeof payload.format === 'string' ? payload.format : 'curl';
      const status = mitm.getBrowserCaptureProxyStatus();
      const proxyUrl = `http://${status.primaryAddress}:${status.port}`;
      // 抓包代理 CA 证书路径（HTTPS 拦截需外部工具显式信任）
      const caCertPath = status.caCertPath;
      const snippets: Record<string, string> = {
        curl: `curl -x ${proxyUrl} --cacert "${caCertPath}" <url>`,
        wget: `wget -e use_proxy=yes -e http_proxy=${proxyUrl} --ca-certificate="${caCertPath}" <url>`,
        python: [
          '# 信任抓包代理 CA 以通过 HTTPS 拦截的证书校验',
          `# 也可设置环境变量：export REQUESTS_CA_BUNDLE="${caCertPath}"`,
          `proxies = {"http": "${proxyUrl}", "https": "${proxyUrl}"}`,
          `requests.get("<url>", proxies=proxies, verify="${caCertPath}")`,
        ].join('\n'),
        node: `// npm i undici\nimport { ProxyAgent, fetch } from 'undici';\nconst dispatcher = new ProxyAgent("${proxyUrl}");\nconst res = await fetch("<url>", { dispatcher });\nconsole.log(res.status);`,
        env:
          process.platform === 'win32'
            ? `setx http_proxy "${proxyUrl}"\nsetx https_proxy "${proxyUrl}"\nsetx NODE_EXTRA_CA_CERTS "${caCertPath}"`
            : `export http_proxy=${proxyUrl}\nexport https_proxy=${proxyUrl}\nexport NODE_EXTRA_CA_CERTS="${caCertPath}"`,
      };
      return { ok: true, snippet: snippets[format] ?? '' };
    }
    case 'analyze': {
      // info 本地 prompt 工厂：构造抓包分析 prompt 并派发到宿主窗口（AI 消费由 IDE 内置 agent 承接）
      const [analysis, control] = await Promise.all([
        import('../../../aiRuntime/ide/browser/captureAnalysis'),
        import('../../../aiRuntime/ide/browser/browserControl'),
      ]);
      const rawMode = typeof payload.mode === 'string' ? payload.mode : 'auto';
      const mode: Parameters<typeof analysis.buildCaptureAnalysis>[1]['mode'] = (
        analysis.CAPTURE_ANALYSIS_MODES as readonly string[]
      ).includes(rawMode)
        ? (rawMode as Parameters<typeof analysis.buildCaptureAnalysis>[1]['mode'])
        : 'auto';
      const details = Array.from(state.requests.values())
        .sort((a, b) => b.startedAt - a.startedAt)
        .map(toDetail);
      const built = analysis.buildCaptureAnalysis(
        {
          requests: details,
          hookEvents: state.hooks,
          storageSnapshots: Array.from(state.storages.values()),
        },
        {
          mode,
          requestIds: Array.isArray(payload.requestIds) ? (payload.requestIds as string[]) : undefined,
          // info 透传自定义附注与请求截取上限（prompt 工厂原生支持，此前调用层丢弃）
          customNote: typeof payload.note === 'string' ? payload.note : undefined,
          maxRequests: typeof payload.maxRequests === 'number' ? payload.maxRequests : undefined,
        },
      );
      const deliver = payload.deliver !== false;
      const dispatchPayload = {
        prompt: built.prompt,
        mode,
        scenes: built.scenes,
        sourceUrl: typeof payload.sourceUrl === 'string' ? payload.sourceUrl : undefined,
        scope: payload.scope,
      };
      // info deliver=false 仅构建不派发（预览 prompt 场景，对齐上游契约）
      const delivered =
        deliver &&
        control.sendToHostWindow(
          hostKey,
          'yuna-shell:captureAnalysisDispatch',
          dispatchPayload,
        );
      if (delivered) {
        const win = (await import('../../../routerWin/ide/yunaAppWindow')).getYunaWindowById(hostKey);
        if (win && !win.isDestroyed()) {
          if (win.isMinimized()) {
            win.restore();
          }
          win.show();
          win.focus();
        }
      }
      return { ok: true, ...dispatchPayload, delivered };
    }
    case 'analysisList':
      // info 渲染层读取 entries（对齐 AgentBrowserWindowSurface 消费形状）
      return { ok: true, entries: readAnalysisRecords() };
    case 'analysisRecord': {
      // info 分析记录登记（按 threadId upsert；正文由宿主 agent 会话承载）
      const threadId = typeof payload.threadId === 'string' ? payload.threadId : '';
      if (!threadId) {
        return { ok: false, error: 'invalid-analysis-record' };
      }
      const records = readAnalysisRecords().filter((r) => r.threadId !== threadId);
      records.unshift({
        id: randomUUID(),
        threadId,
        mode: typeof payload.mode === 'string' ? payload.mode : 'auto',
        title: typeof payload.title === 'string' ? payload.title : 'Capture analysis',
        sourceUrl: typeof payload.sourceUrl === 'string' ? payload.sourceUrl : '',
        createdAt: Date.now(),
      });
      writeAnalysisRecords(records);
      return { ok: true };
    }
    case 'analysisRemove': {
      // info 按记录 id 移除
      const id = typeof payload.id === 'string' ? payload.id : '';
      if (!id) {
        return { ok: false, error: 'invalid-analysis-remove' };
      }
      writeAnalysisRecords(readAnalysisRecords().filter((r) => r.id !== id));
      return { ok: true };
    }

    case 'commandResult': {
      // info 浏览器控制命令回执：转交 browserControl 唤醒挂起等待方（未匹配时静默忽略）
      const { resolveBrowserCommandResult } = await import('../../../aiRuntime/ide/browser/browserControl');
      return { ok: resolveBrowserCommandResult(payload) };
    }

    default:
      return { ok: false, error: `unknown-capture-action: ${action}` };
  }
};
