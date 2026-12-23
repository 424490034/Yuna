/**
 * 本地 OpenAI 兼容 API 服务器：/v1/models 与 /v1/chat/completions（支持流式）。
 */
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type {
  ApiRequestLog,
  ApiServerSettings,
  ApiServerStatus,
} from '../../../shared/localLlm/apiServer';
import { resolveModeLoad } from '../../../shared/localLlm/modes';
import type { CodingChatService } from './codingChat';
import { CLOUD_ID_PREFIX } from '../../../shared/localLlm/cloud';

// 服务器依赖
export interface LocalApiServerDeps {
  service: CodingChatService;
  // 云模型适配（提供时 openrouter/ 前缀的请求走云端）
  cloud?: LocalApiCloudAdapter;
  // 租用实例适配（提供时 vast/ 前缀的请求走隧道）
  remote?: LocalApiRemoteAdapter;
  // 自动加载后等待实例就绪的最长毫秒数（默认 120 秒）
  loadTimeoutMs?: number;
  now?: () => number;
  newId?: () => string;
}

// 云模型适配接口
export interface LocalApiCloudAdapter {
  listModels(): Promise<{ id: string }[]>;
  chat(body: Record<string, unknown>): Promise<{ ok: boolean; value?: unknown; error?: string }>;
  chatStream(
    body: Record<string, unknown>,
    onChunk: (chunk: Uint8Array) => void,
  ): Promise<{ ok: boolean; error?: string }>;
}

// 租用实例适配接口（id 为去掉 vast/ 前缀的名字）
export interface LocalApiRemoteAdapter {
  listModels(): Promise<{ id: string }[]>;
  chat(
    id: string,
    body: Record<string, unknown>,
  ): Promise<{ ok: boolean; value?: unknown; error?: string }>;
  chatStream(
    id: string,
    body: Record<string, unknown>,
    onChunk: (chunk: Uint8Array) => void,
  ): Promise<{ ok: boolean; error?: string }>;
}

// 请求体上限
const MAX_BODY_BYTES = 20 * 1024 * 1024;

// 本地 API 服务器
export class LocalApiServer {
  private server: http.Server | null = null;
  private settings: ApiServerSettings | null = null;
  private logs: ApiRequestLog[] = [];
  private readonly now: () => number;
  private readonly newId: () => string;
  // 加载就绪超时上限（毫秒）
  private readonly loadTimeoutMs: number;
  // 模型加载串行门（避免并发请求重复触发加载）
  private loadGate: Promise<unknown> = Promise.resolve();
  // 最近一次请求活动时间戳
  private lastRequestAt = 0;
  // 当前在途请求数
  private activeRequests = 0;
  // 空闲卸载定时器
  private idleTimer: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly deps: LocalApiServerDeps) {
    this.now = deps.now ?? Date.now;
    this.newId = deps.newId ?? randomUUID;
    this.loadTimeoutMs = deps.loadTimeoutMs ?? 120_000;
  }

  // 当前状态
  status(): ApiServerStatus {
    const address = this.server?.address();
    const port = address && typeof address !== 'string' ? (address as AddressInfo).port : null;
    if (!this.server || port === null) return { running: false, port: null, address: null };
    const host = this.settings?.bind === 'lan' ? '0.0.0.0' : '127.0.0.1';
    return { running: true, port, address: `http://${host}:${port}` };
  }

  // 请求日志
  getLogs(): ApiRequestLog[] {
    return [...this.logs].reverse();
  }

  // 启动
  async start(settings: ApiServerSettings): Promise<ApiServerStatus> {
    await this.stop();
    this.settings = settings;
    this.lastRequestAt = this.now();
    const server = http.createServer((req, res) => {
      void this.handle(req, res).catch((error) => {
        this.respond(res, 500, { error: { message: String(error) } });
      });
    });
    this.server = server;
    // 空闲检查每 15 秒一次，unref 防止阻止进程退出
    this.idleTimer = setInterval(() => {
      void this.maybeIdleUnload();
    }, 15000);
    this.idleTimer.unref?.();
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(settings.port, settings.bind === 'lan' ? '0.0.0.0' : '127.0.0.1', () => {
        server.off('error', reject);
        resolve();
      });
    });
    return this.status();
  }

  // 停止
  async stop(): Promise<void> {
    const server = this.server;
    this.server = null;
    if (this.idleTimer) {
      clearInterval(this.idleTimer);
      this.idleTimer = null;
    }
    if (!server) return;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  // 写响应
  private respond(res: http.ServerResponse, status: number, body: unknown): void {
    if (res.writableEnded) return;
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(body));
  }

  // 处理请求
  private async handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const settings = this.settings;
    if (!settings) return this.respond(res, 503, { error: { message: 'Server is not ready.' } });
    if (settings.cors) {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    }
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const route = url.pathname.replace(/\/+$/, '') || '/';
    if (settings.apiKey) {
      const auth = req.headers.authorization ?? '';
      if (auth !== `Bearer ${settings.apiKey}`) {
        this.respond(res, 401, { error: { message: 'Invalid API key.' } });
        return;
      }
    }
    if (req.method === 'GET' && (route === '/v1/models' || route === '/models' || route === '/api/v0/models')) {
      const snapshot = this.deps.service.getSnapshot();
      const cloud = this.deps.cloud ? await this.deps.cloud.listModels() : [];
      const remote = this.deps.remote ? await this.deps.remote.listModels() : [];
      this.respond(res, 200, {
        object: 'list',
        data: snapshot.models.map((model) => ({
          id: model.id,
          object: 'model',
          owned_by: 'local-llm',
        })).concat(
          cloud.map((model) => ({ id: model.id, object: 'model', owned_by: 'openrouter' })),
          remote.map((model) => ({ id: model.id, object: 'model', owned_by: 'rental' })),
        ),
      });
      return;
    }
    if (req.method === 'GET' && route.startsWith('/v1/models/')) {
      const id = decodeURIComponent(route.slice('/v1/models/'.length));
      const model = this.deps.service.getSnapshot().models.find((m) => m.id === id);
      if (!model) {
        this.respond(res, 404, { error: { message: 'Unknown model.' } });
        return;
      }
      this.respond(res, 200, { id: model.id, object: 'model', owned_by: 'local-llm' });
      return;
    }
    if (req.method === 'POST' && url.pathname === '/v1/chat/completions') {
      await this.chat(req, res);
      return;
    }
    if (req.method === 'POST' && (route === '/v1/completions' || route === '/completions')) {
      await this.completions(req, res);
      return;
    }
    if (req.method === 'POST' && route === '/v1/tokenize') {
      await this.tokenize(req, res);
      return;
    }
    if (req.method === 'GET' && (route === '/health' || route === '/v1/health')) {
      const snapshot = this.deps.service.getSnapshot();
      const ready = snapshot.instances.filter((instance) => instance.state === 'ready').length;
      this.respond(res, 200, { status: 'ok', models: snapshot.models.length, instances: ready });
      return;
    }
    if (req.method === 'POST' && url.pathname === '/v1/messages') {
      await this.anthropicMessages(req, res);
      return;
    }
    if (req.method === 'POST' && url.pathname === '/v1/messages/count_tokens') {
      await this.anthropicCountTokens(req, res);
      return;
    }
    this.respond(res, 404, { error: { message: `Unknown path ${url.pathname}` } });
  }

  // 判断某模型当前是否已有可服务实例
  private isModelReady(modelId: string): boolean {
    const snap = this.deps.service.getSnapshot();
    return snap.instances.some(
      (i) => i.modelId === modelId && (i.state === 'ready' || i.state === 'busy' || i.state === 'idle'),
    );
  }

  // 确保指定模型已就绪：未就绪时按设置串行加载并校验最终状态，失败返回明确错误而不误用其它模型
  private async ensureModelLoaded(
    modelId: string,
    log: ApiRequestLog,
    res: http.ServerResponse,
  ): Promise<boolean> {
    if (this.isModelReady(modelId)) {
      return true;
    }
    const settings = this.settings;
    if (settings && settings.autoLoadOnRequest === false) {
      log.status = 409;
      log.error = 'Model is not loaded and auto-load is disabled.';
      this.respond(res, 409, { error: { message: 'Model is not loaded and auto-load is disabled.' } });
      return false;
    }
    const loadJob = this.loadGate.then(async () => {
      if (this.isModelReady(modelId)) {
        return;
      }
      const preset = resolveModeLoad({}, undefined, 'coding');
      const result = await this.deps.service.loadInstance({ modelId, preset });
      if (result && typeof result === 'object' && 'fault' in result && (result as { fault?: unknown }).fault) {
        throw new Error('load_failed');
      }
    });
    this.loadGate = loadJob.catch(() => undefined);
    await loadJob.catch(() => undefined);
    // loadInstance 返回后实例可能仍处于加载态：轮询刷新快照直至就绪或超时
    const deadline = Date.now() + this.loadTimeoutMs;
    while (!this.isModelReady(modelId) && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 500));
      try {
        await this.deps.service.refreshInstances();
      } catch {
        // 刷新失败继续重试直到超时
      }
    }
    if (!this.isModelReady(modelId)) {
      log.status = 503;
      log.error = 'Requested model is not ready after load.';
      this.respond(res, 503, { error: { message: 'Requested model failed to become ready.' } });
      return false;
    }
    return true;
  }

  // 空闲自动卸载检查
  private async maybeIdleUnload(): Promise<void> {
    const settings = this.settings;
    const minutes = settings?.idleUnloadMinutes ?? 0;
    if (!minutes || minutes <= 0 || this.activeRequests > 0) {
      return;
    }
    if (this.now() - this.lastRequestAt < minutes * 60_000) {
      return;
    }
    const instances = this.deps.service
      .getSnapshot()
      .instances.filter((i) => (i.state === 'ready' || i.state === 'idle') && i.canUnload !== false);
    this.lastRequestAt = this.now();
    for (const instance of instances) {
      try {
        await this.deps.service.unloadInstance?.({ instanceId: instance.id, force: false });
      } catch {
        // 单个实例卸载失败不影响其余
      }
    }
  }

  // 读取请求体
  private readBody(req: http.IncomingMessage): Promise<string> {
    return new Promise((resolve, reject) => {
      const chunks: Buffer[] = [];
      let size = 0;
      req.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > MAX_BODY_BYTES) {
          reject(new Error('Request body too large.'));
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });
      req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      req.on('error', reject);
    });
  }

  // 聊天补全
  private async chat(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const settings = this.settings;
    if (!settings) return this.respond(res, 503, { error: { message: 'Server is not ready.' } });
    const started = this.now();
    const log: ApiRequestLog = {
      id: this.newId(),
      at: started,
      method: 'POST',
      path: '/v1/chat/completions',
    };
    this.logs.push(log);
    this.activeRequests += 1;
    this.lastRequestAt = this.now();
    if (this.logs.length > 500) this.logs.splice(0, this.logs.length - 500);
    try {
      let body: Record<string, unknown>;
      try {
        const raw = await this.readBody(req);
        const parsed: unknown = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          throw new Error('invalid body');
        }
        body = parsed as Record<string, unknown>;
      } catch {
        log.status = 400;
        log.error = 'Invalid JSON body.';
        this.respond(res, 400, { error: { message: 'Invalid JSON body.' } });
        return;
      }
      const requestedModel = typeof body.model === 'string' ? body.model : '';
      log.requestedModel = requestedModel || undefined;
      // 租用实例模型：经 ssh 隧道访问实例上的 llama-server
      if (requestedModel.startsWith('vast/') && this.deps.remote) {
        const name = requestedModel.slice('vast/'.length);
        log.model = requestedModel;
        const stream = body.stream === true;
        log.stream = stream;
        const cloudBody: Record<string, unknown> = { ...body, model: name };
        if (stream) {
          res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
          const result = await this.deps.remote.chatStream(name, cloudBody, (chunk) => res.write(Buffer.from(chunk)));
          log.status = result.ok ? 200 : 502;
          if (!result.ok) log.error = result.error ?? 'Rental request failed.';
          res.end();
          return;
        }
        const result = await this.deps.remote.chat(name, cloudBody);
        if (!result.ok || result.value === undefined) {
          log.status = 502;
          log.error = result.error ?? 'Rental request failed.';
          this.respond(res, 502, { error: { message: 'Rental request failed.' } });
          return;
        }
        log.status = 200;
        this.respond(res, 200, result.value);
        return;
      }
      if (requestedModel.startsWith('vast/')) {
        log.status = 404;
        this.respond(res, 404, { error: { message: `The model ${requestedModel} is not available.` } });
        return;
      }
      // 云模型：经 OpenRouter 适配，不加载本地实例
      if (requestedModel.startsWith(CLOUD_ID_PREFIX)) {
        if (!this.deps.cloud) {
          log.status = 404;
          log.error = 'Unknown model.';
          this.respond(res, 404, { error: { message: `The model ${requestedModel} is not available.` } });
          return;
        }
        const cloudBody: Record<string, unknown> = {
          ...body,
          model: requestedModel.slice(CLOUD_ID_PREFIX.length),
        };
        log.model = requestedModel;
        const stream = body.stream === true;
        log.stream = stream;
        if (stream) {
          res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
          const result = await this.deps.cloud.chatStream(cloudBody, (chunk) => res.write(Buffer.from(chunk)));
          log.status = result.ok ? 200 : 502;
          if (!result.ok) log.error = result.error ?? 'Cloud request failed.';
          res.end();
          return;
        }
        const result = await this.deps.cloud.chat(cloudBody);
        if (!result.ok || result.value === undefined) {
          log.status = 502;
          log.error = result.error ?? 'Cloud request failed.';
          this.respond(res, 502, { error: { message: 'Cloud request failed.' } });
          return;
        }
        log.status = 200;
        this.respond(res, 200, result.value);
        return;
      }
      const snapshot = this.deps.service.getSnapshot();
      const known = new Set(snapshot.models.map((m) => m.id));
      let modelId = requestedModel && known.has(requestedModel) ? requestedModel : '';
      if (!modelId && requestedModel && !settings.unknownModelFallback) {
        log.status = 404;
        log.error = 'Unknown model.';
        this.respond(res, 404, { error: { message: `The model ${requestedModel} is not in the library.` } });
        return;
      }
      if (!modelId) modelId = settings.defaultModelId && known.has(settings.defaultModelId) ? settings.defaultModelId : '';
      if (!modelId) {
        const loaded = snapshot.instances.find((i) => i.state === 'ready' || i.state === 'busy' || i.state === 'idle');
        modelId = loaded?.modelId ?? '';
      }
      if (!modelId) {
        log.status = 400;
        log.error = 'No model specified and none loaded.';
        this.respond(res, 400, { error: { message: 'No model specified and none loaded.' } });
        return;
      }
      log.model = modelId;
      if (!Array.isArray(body.messages)) {
        log.status = 400;
        log.error = 'messages is required.';
        this.respond(res, 400, { error: { message: 'messages is required.' } });
        return;
      }
      // 模型未加载则按设置加载，加载失败则中止而不是误用其它模型
      if (!(await this.ensureModelLoaded(modelId, log, res))) {
        return;
      }
      const client = this.deps.service.getSupervisor().getHttpClient();
      if (!client) throw new Error('Local model engine is not ready.');
      const request: Record<string, unknown> = { model: modelId, messages: body.messages };
      for (const key of [
        'temperature', 'top_p', 'top_k', 'min_p', 'repeat_penalty', 'presence_penalty',
        'frequency_penalty', 'max_tokens', 'seed', 'stop', 'tools', 'tool_choice', 'response_format',
      ]) {
        if (body[key] !== undefined) request[key] = body[key];
      }
      const stream = body.stream === true;
      log.stream = stream;
      if (stream) {
        const result = await client.chatCompletionsStream(request as never);
        if (!result.ok) {
          log.status = 502;
          log.error = 'Model request failed.';
          this.respond(res, 502, { error: { message: 'Model request failed.' } });
          return;
        }
        log.status = 200;
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
        const reader = result.value.stream.getReader();
        let firstChunkAt = 0;
        let contentEvents = 0;
        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            if (!firstChunkAt) {
              firstChunkAt = this.now();
              log.ttftMs = firstChunkAt - started;
            }
            // 统计非空增量事件估算流式输出速度
            const textPart = new TextDecoder().decode(value);
            contentEvents += (textPart.match(/"content"\s*:\s*"[^"]+"/g) || []).length;
            res.write(Buffer.from(value));
          }
        } finally {
          res.end();
        }
        if (firstChunkAt && contentEvents > 0) {
          const decodeSec = Math.max(0.05, (this.now() - firstChunkAt) / 1000);
          log.tokensPerSecond = Math.round((contentEvents / decodeSec) * 10) / 10;
        }
        return;
      }
      const result = await client.chatCompletions(request as never);
      if (!result.ok) {
        log.status = 502;
        log.error = 'Model request failed.';
        this.respond(res, 502, { error: { message: 'Model request failed.' } });
        return;
      }
      // 记录输入/输出 token 与实际速度供监控使用
      const usage = (result.value as { usage?: { prompt_tokens?: unknown; completion_tokens?: unknown } } | null)?.usage;
      if (usage && typeof usage.prompt_tokens === 'number') log.promptTokens = usage.prompt_tokens;
      if (usage && typeof usage.completion_tokens === 'number') log.completionTokens = usage.completion_tokens;
      if (log.completionTokens && log.durationMs !== undefined) {
        log.tokensPerSecond = Math.round((log.completionTokens / Math.max(0.05, log.durationMs / 1000)) * 10) / 10;
      }
      log.ttftMs = Math.max(1, this.now() - started);
      log.status = 200;
      this.respond(res, 200, result.value);
    } catch (error) {
      log.status = 500;
      log.error = error instanceof Error ? error.message : String(error);
      this.respond(res, 500, { error: { message: log.error } });
    } finally {
      log.durationMs = this.now() - started;
      this.activeRequests = Math.max(0, this.activeRequests - 1);
      this.lastRequestAt = this.now();
    }
  }

  // 解析请求里的模型（未加载时尝试加载）；失败已回应并返回空串
  private async resolveRequestedModel(
    requestedModel: string,
    log: ApiRequestLog,
    res: http.ServerResponse,
  ): Promise<string> {
    const settings = this.settings;
    if (!settings) {
      this.respond(res, 503, { error: { message: 'Server is not ready.' } });
      return '';
    }
    const snapshot = this.deps.service.getSnapshot();
    const known = new Set(snapshot.models.map((m) => m.id));
    log.requestedModel = requestedModel || undefined;
    let modelId = requestedModel && known.has(requestedModel) ? requestedModel : '';
    if (!modelId && requestedModel && !settings.unknownModelFallback) {
      log.status = 404;
      log.error = 'Unknown model.';
      this.respond(res, 404, { error: { message: `The model ${requestedModel} is not in the library.` } });
      return '';
    }
    if (!modelId && settings.defaultModelId && known.has(settings.defaultModelId)) {
      modelId = settings.defaultModelId;
    }
    if (!modelId) {
      const loaded = snapshot.instances.find((i) => i.state === 'ready' || i.state === 'busy' || i.state === 'idle');
      modelId = loaded?.modelId ?? '';
    }
    if (!modelId) {
      log.status = 400;
      log.error = 'No model specified and none loaded.';
      this.respond(res, 400, { error: { message: 'No model specified and none loaded.' } });
      return '';
    }
    log.model = modelId;
    if (!(await this.ensureModelLoaded(modelId, log, res))) {
      return '';
    }
    return modelId;
  }

  // 从字符串或文本块数组里取文本；出现不支持的块返回 null
  private static blocksText(content: unknown): string | null {
    if (typeof content === 'string') return content;
    if (!Array.isArray(content)) return null;
    const parts: string[] = [];
    for (const item of content) {
      if (!item || typeof item !== 'object') return null;
      const block = item as Record<string, unknown>;
      if (block.type === 'text' && typeof block.text === 'string') parts.push(block.text);
      else return null;
    }
    return parts.join('\n');
  }

  // 分词端点：透传到就绪实例的 /tokenize
  private async tokenize(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const started = this.now();
    const log: ApiRequestLog = { id: this.newId(), at: started, method: 'POST', path: '/v1/tokenize' };
    this.logs.push(log);
    this.activeRequests += 1;
    this.lastRequestAt = this.now();
    if (this.logs.length > 500) this.logs.splice(0, this.logs.length - 500);
    try {
      let body: Record<string, unknown>;
      try {
        const parsed: unknown = JSON.parse(await this.readBody(req));
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('invalid body');
        body = parsed as Record<string, unknown>;
      } catch {
        log.status = 400;
        this.respond(res, 400, { error: { message: 'Invalid JSON body.' } });
        return;
      }
      const content =
        typeof body.prompt === 'string'
          ? body.prompt
          : typeof body.input === 'string'
            ? body.input
            : '';
      if (!content) {
        log.status = 400;
        this.respond(res, 400, { error: { message: 'prompt is required.' } });
        return;
      }
      const client = this.deps.service.getSupervisor().getHttpClient();
      if (!client) {
        log.status = 409;
        this.respond(res, 409, { error: { message: 'No model instance is ready.' } });
        return;
      }
      const upstream = await fetch(`${client.baseUrl}/tokenize`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content, add_bos: body.add_bos === true }),
      });
      if (!upstream.ok) {
        log.status = 502;
        this.respond(res, 502, { error: { message: `Engine tokenize failed (HTTP ${upstream.status}).` } });
        return;
      }
      const data = (await upstream.json()) as { tokens?: unknown[]; token_count?: number };
      const tokens = Array.isArray(data.tokens) ? data.tokens : [];
      log.status = 200;
      this.respond(res, 200, {
        object: 'tokenize.list',
        model: client.baseUrl,
        tokens,
        token_count: typeof data.token_count === 'number' ? data.token_count : tokens.length,
      });
    } catch (error) {
      log.status = 500;
      log.error = error instanceof Error ? error.message : String(error);
      this.respond(res, 500, { error: { message: log.error } });
    } finally {
      log.durationMs = this.now() - started;
      this.activeRequests = Math.max(0, this.activeRequests - 1);
      this.lastRequestAt = this.now();
    }
  }

  // 传统文本补全端点：prompt 映射为一条用户消息
  private async completions(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const started = this.now();
    const log: ApiRequestLog = { id: this.newId(), at: started, method: 'POST', path: '/v1/completions' };
    this.logs.push(log);
    this.activeRequests += 1;
    this.lastRequestAt = this.now();
    if (this.logs.length > 500) this.logs.splice(0, this.logs.length - 500);
    try {
      let body: Record<string, unknown>;
      try {
        const parsed: unknown = JSON.parse(await this.readBody(req));
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('invalid body');
        body = parsed as Record<string, unknown>;
      } catch {
        log.status = 400;
        this.respond(res, 400, { error: { message: 'Invalid JSON body.' } });
        return;
      }
      const requested = typeof body.model === 'string' ? body.model : '';
      const modelId = await this.resolveRequestedModel(requested, log, res);
      if (!modelId) return;
      const prompt = Array.isArray(body.prompt)
        ? (body.prompt as unknown[]).map((p) => String(p)).join('\n')
        : String(body.prompt ?? '');
      if (!prompt.trim()) {
        log.status = 400;
        this.respond(res, 400, { error: { message: 'prompt is required.' } });
        return;
      }
      const request: Record<string, unknown> = {
        model: modelId,
        messages: [{ role: 'user', content: prompt }],
        max_tokens:
          typeof body.max_tokens === 'number' && body.max_tokens > 0 ? Math.floor(body.max_tokens) : 1024,
      };
      if (typeof body.temperature === 'number') request.temperature = body.temperature;
      if (typeof body.top_p === 'number') request.top_p = body.top_p;
      if (Array.isArray(body.stop)) {
        request.stop = (body.stop as unknown[]).filter((s): s is string => typeof s === 'string');
      }
      if (typeof body.seed === 'number') request.seed = body.seed;
      const client = this.deps.service.getSupervisor().getHttpClient();
      if (!client) throw new Error('Local model engine is not ready.');
      const id = `cmpl-${this.newId().replace(/-/g, '').slice(0, 20)}`;
      const created = Math.floor(started / 1000);
      const stream = body.stream === true;
      log.stream = stream;
      if (stream) {
        const result = await client.chatCompletionsStream(request as never);
        if (!result.ok) {
          log.status = 502;
          this.respond(res, 502, { error: { message: 'Model request failed.' } });
          return;
        }
        log.status = 200;
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
        const reader = result.value.stream.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            let at = buffer.indexOf('\n\n');
            while (at >= 0) {
              const rawEvent = buffer.slice(0, at);
              buffer = buffer.slice(at + 2);
              for (const line of rawEvent.split('\n')) {
                if (!line.startsWith('data:')) continue;
                const payload = line.slice(5).trim();
                if (!payload || payload === '[DONE]') continue;
                try {
                  const chunk = JSON.parse(payload) as {
                    choices?: { delta?: { content?: string }; finish_reason?: string | null }[];
                  };
                  const choice = chunk.choices?.[0];
                  res.write(
                    `data: ${JSON.stringify({
                      id,
                      object: 'text_completion',
                      created,
                      model: modelId,
                      choices: [
                        {
                          index: 0,
                          text: choice?.delta?.content ?? '',
                          finish_reason: choice?.finish_reason ?? null,
                        },
                      ],
                    })}\n\n`,
                  );
                } catch {
                  // 忽略非 JSON 行
                }
              }
              at = buffer.indexOf('\n\n');
            }
          }
          res.write('data: [DONE]\n\n');
        } finally {
          res.end();
        }
        return;
      }
      const result = await client.chatCompletions(request as never);
      if (!result.ok) {
        log.status = 502;
        this.respond(res, 502, { error: { message: 'Model request failed.' } });
        return;
      }
      const value = result.value as {
        choices?: { message?: { content?: string }; finish_reason?: string | null }[];
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      };
      const choice = value.choices?.[0];
      log.status = 200;
      this.respond(res, 200, {
        id,
        object: 'text_completion',
        created,
        model: modelId,
        choices: [
          {
            index: 0,
            text: choice?.message?.content ?? '',
            logprobs: null,
            finish_reason: choice?.finish_reason ?? null,
          },
        ],
        usage: value.usage ?? null,
      });
    } catch (error) {
      log.status = 500;
      log.error = error instanceof Error ? error.message : String(error);
      this.respond(res, 500, { error: { message: log.error } });
    } finally {
      log.durationMs = this.now() - started;
      this.activeRequests = Math.max(0, this.activeRequests - 1);
      this.lastRequestAt = this.now();
    }
  }

  // Anthropic /v1/messages 兼容端点：转成对话调用，回 Anthropic 形状
  private async anthropicMessages(
    req: http.IncomingMessage,
    res: http.ServerResponse,
  ): Promise<void> {
    const started = this.now();
    const log: ApiRequestLog = {
      id: this.newId(),
      at: started,
      method: 'POST',
      path: '/v1/messages',
    };
    this.logs.push(log);
    this.activeRequests += 1;
    this.lastRequestAt = this.now();
    if (this.logs.length > 500) this.logs.splice(0, this.logs.length - 500);
    try {
      let body: Record<string, unknown>;
      try {
        const parsed: unknown = JSON.parse(await this.readBody(req));
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('invalid body');
        body = parsed as Record<string, unknown>;
      } catch {
        log.status = 400;
        this.respond(res, 400, { type: 'error', error: { type: 'invalid_request_error', message: 'Invalid JSON body.' } });
        return;
      }
      const modelId = await this.resolveRequestedModel(
        typeof body.model === 'string' ? body.model : '',
        log,
        res,
      );
      if (!modelId) return;
      const chatMessages: { role: string; content: string }[] = [];
      if (body.system !== undefined) {
        const system = LocalApiServer.blocksText(body.system);
        if (system === null) {
          log.status = 400;
          this.respond(res, 400, { type: 'error', error: { type: 'invalid_request_error', message: 'system must be text blocks.' } });
          return;
        }
        if (system.trim()) chatMessages.push({ role: 'system', content: system });
      }
      if (!Array.isArray(body.messages) || body.messages.length === 0) {
        log.status = 400;
        this.respond(res, 400, { type: 'error', error: { type: 'invalid_request_error', message: 'messages is required.' } });
        return;
      }
      for (const item of body.messages) {
        const m = (item ?? {}) as Record<string, unknown>;
        const role = m.role === 'assistant' ? 'assistant' : m.role === 'user' ? 'user' : null;
        const text = LocalApiServer.blocksText(m.content);
        if (!role || text === null) {
          log.status = 400;
          this.respond(res, 400, {
            type: 'error',
            error: { type: 'invalid_request_error', message: 'Only user/assistant messages with text blocks are supported.' },
          });
          return;
        }
        chatMessages.push({ role, content: text });
      }
      const request: Record<string, unknown> = {
        model: modelId,
        messages: chatMessages,
        max_tokens:
          typeof body.max_tokens === 'number' && body.max_tokens > 0 ? Math.floor(body.max_tokens) : 1024,
      };
      if (typeof body.temperature === 'number') request.temperature = body.temperature;
      if (typeof body.top_p === 'number') request.top_p = body.top_p;
      if (Array.isArray(body.stop_sequences)) {
        request.stop = (body.stop_sequences as unknown[]).filter((s): s is string => typeof s === 'string');
      }
      const client = this.deps.service.getSupervisor().getHttpClient();
      if (!client) throw new Error('Local model engine is not ready.');
      const id = `localmsg_${this.newId().replace(/-/g, '').slice(0, 20)}`;
      // 结束原因映射
      const stopReason = (finish: string | null | undefined): string =>
        finish === 'length' ? 'max_tokens' : 'end_turn';
      const stream = body.stream === true;
      log.stream = stream;
      if (stream) {
        const result = await client.chatCompletionsStream(request as never);
        if (!result.ok) {
          log.status = 502;
          this.respond(res, 502, { type: 'error', error: { type: 'api_error', message: 'Model request failed.' } });
          return;
        }
        log.status = 200;
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
        const send = (event: string, data: unknown): void => {
          res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
        };
        send('message_start', {
          type: 'message_start',
          message: {
            id,
            type: 'message',
            role: 'assistant',
            model: modelId,
            content: [],
            stop_reason: null,
            stop_sequence: null,
            usage: { input_tokens: 0, output_tokens: 0 },
          },
        });
        send('content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } });
        const reader = result.value.stream.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let finish: string | undefined;
        let outChars = 0;
        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            let at = buffer.indexOf('\n\n');
            while (at >= 0) {
              const rawEvent = buffer.slice(0, at);
              buffer = buffer.slice(at + 2);
              for (const line of rawEvent.split('\n')) {
                if (!line.startsWith('data:')) continue;
                const payload = line.slice(5).trim();
                if (!payload || payload === '[DONE]') continue;
                try {
                  const chunk = JSON.parse(payload) as {
                    choices?: { delta?: { content?: string }; finish_reason?: string | null }[];
                  };
                  const choice = chunk.choices?.[0];
                  const piece = choice?.delta?.content ?? '';
                  if (piece) {
                    outChars += piece.length;
                    send('content_block_delta', {
                      type: 'content_block_delta',
                      index: 0,
                      delta: { type: 'text_delta', text: piece },
                    });
                  }
                  if (choice?.finish_reason) finish = choice.finish_reason;
                } catch {
                  // 忽略非 JSON 行
                }
              }
              at = buffer.indexOf('\n\n');
            }
          }
          send('content_block_stop', { type: 'content_block_stop', index: 0 });
          send('message_delta', {
            type: 'message_delta',
            delta: { stop_reason: stopReason(finish), stop_sequence: null },
            usage: { output_tokens: Math.ceil(outChars / 4) },
          });
          send('message_stop', { type: 'message_stop' });
        } finally {
          res.end();
        }
        return;
      }
      const result = await client.chatCompletions(request as never);
      if (!result.ok) {
        log.status = 502;
        this.respond(res, 502, { type: 'error', error: { type: 'api_error', message: 'Model request failed.' } });
        return;
      }
      const value = result.value as {
        choices?: { message?: { content?: string }; finish_reason?: string | null }[];
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      };
      const choice = value.choices?.[0];
      const text = choice?.message?.content ?? '';
      log.status = 200;
      this.respond(res, 200, {
        id,
        type: 'message',
        role: 'assistant',
        model: modelId,
        content: [{ type: 'text', text }],
        stop_reason: stopReason(choice?.finish_reason),
        stop_sequence: null,
        usage: {
          input_tokens:
            value.usage?.prompt_tokens ?? Math.ceil(JSON.stringify(chatMessages).length / 4),
          output_tokens: value.usage?.completion_tokens ?? Math.ceil(text.length / 4),
        },
      });
    } catch (error) {
      log.status = 500;
      log.error = error instanceof Error ? error.message : String(error);
      this.respond(res, 500, { type: 'error', error: { type: 'api_error', message: log.error } });
    } finally {
      log.durationMs = this.now() - started;
      this.activeRequests = Math.max(0, this.activeRequests - 1);
      this.lastRequestAt = this.now();
    }
  }

  // Anthropic 计数端点：按字符估算输入 token
  private async anthropicCountTokens(
    req: http.IncomingMessage,
    res: http.ServerResponse,
  ): Promise<void> {
    let body: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(await this.readBody(req));
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('invalid body');
      body = parsed as Record<string, unknown>;
    } catch {
      this.respond(res, 400, { type: 'error', error: { type: 'invalid_request_error', message: 'Invalid JSON body.' } });
      return;
    }
    let chars = 0;
    const system = body.system === undefined ? '' : LocalApiServer.blocksText(body.system);
    if (system) chars += system.length;
    if (Array.isArray(body.messages)) {
      for (const item of body.messages) {
        const text = LocalApiServer.blocksText((item as { content?: unknown })?.content);
        if (text) chars += text.length;
      }
    }
    if (body.tools !== undefined) chars += JSON.stringify(body.tools).length;
    this.respond(res, 200, { input_tokens: Math.ceil(chars / 4) });
  }
}
