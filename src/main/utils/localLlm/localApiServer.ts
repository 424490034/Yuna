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

// 服务器依赖
export interface LocalApiServerDeps {
  service: CodingChatService;
  now?: () => number;
  newId?: () => string;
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

  constructor(private readonly deps: LocalApiServerDeps) {
    this.now = deps.now ?? Date.now;
    this.newId = deps.newId ?? randomUUID;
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
    const server = http.createServer((req, res) => {
      void this.handle(req, res).catch((error) => {
        this.respond(res, 500, { error: { message: String(error) } });
      });
    });
    this.server = server;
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
    if (settings.apiKey) {
      const auth = req.headers.authorization ?? '';
      if (auth !== `Bearer ${settings.apiKey}`) {
        this.respond(res, 401, { error: { message: 'Invalid API key.' } });
        return;
      }
    }
    if (req.method === 'GET' && url.pathname === '/v1/models') {
      const snapshot = this.deps.service.getSnapshot();
      this.respond(res, 200, {
        object: 'list',
        data: snapshot.models.map((model) => ({
          id: model.id,
          object: 'model',
          owned_by: 'local-llm',
        })),
      });
      return;
    }
    if (req.method === 'POST' && url.pathname === '/v1/chat/completions') {
      await this.chat(req, res);
      return;
    }
    this.respond(res, 404, { error: { message: `Unknown path ${url.pathname}` } });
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
      // 模型未加载则加载
      const ready = snapshot.instances.some(
        (i) => i.modelId === modelId && (i.state === 'ready' || i.state === 'busy' || i.state === 'idle'),
      );
      if (!ready) {
        const preset = resolveModeLoad({}, undefined, 'coding');
        await this.deps.service.loadInstance({ modelId, preset }).catch(() => undefined);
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
        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            res.write(Buffer.from(value));
          }
        } finally {
          res.end();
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
      log.status = 200;
      this.respond(res, 200, result.value);
    } catch (error) {
      log.status = 500;
      log.error = error instanceof Error ? error.message : String(error);
      this.respond(res, 500, { error: { message: log.error } });
    } finally {
      log.durationMs = this.now() - started;
    }
  }
}
