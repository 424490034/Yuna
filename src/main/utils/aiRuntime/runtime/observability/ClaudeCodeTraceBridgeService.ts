// info Claude Code Trace Bridge 服务
// info 功能：启动本地 HTTP 服务器接收 Claude Code SDK 发出的 OTLP telemetry 数据
// info   - 监听 OTLP endpoint（/v1/traces、/v1/logs 等路径均接收）
// info   - 仅接受 application/json 和 application/x-ndstream 内容类型
// info   - 支持 gzip 解压，带 gzip 炸弹防护（Content-Length + 解压后双重校验）
// info   - 仅在 developer mode 启用时才允许启动
// info   - 提取 W3C traceparent 头并缓存活跃 trace 上下文
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { createGunzip } from 'node:zlib';

import { aiLogger } from '../../../logger';
import {
  ClaudeCodeOtlpAdapter,
  type ClaudeCodeOtlpParseResult,
} from './ClaudeCodeOtlpAdapter';

// info 默认监听端口（0 表示由操作系统自动分配可用端口）
const DEFAULT_PORT = 0;

// info 默认监听地址（仅本地回环，避免暴露到外网）
const DEFAULT_HOST = '127.0.0.1';

// info 默认最大 body 字节数（10MB，用于防护 gzip 炸弹和超大请求）
const DEFAULT_MAX_BODY_BYTES = 10_485_760;

// info 最大 payload 大小限制（10MB）
const MAX_PAYLOAD_SIZE = 10 * 1024 * 1024;

// info 默认 trace 上下文存活时间（30 分钟，超时自动清理）
const DEFAULT_CONTEXT_TTL_MS = 1_800_000;

// info 允许的内容类型白名单
const ALLOWED_CONTENT_TYPES = new Set([
  'application/json',
  'application/x-ndstream',
]);

// info W3C traceparent 格式校验正则（version-traceid-spanid-flags）
const TRACEPARENT_REGEX = /^[0-9a-f]{32}-[0-9a-f]{16}-[0-9a-f]{2}-[0-9a-f]+$/;

// info Trace 上下文（携带 trace 上下文信息）
export interface ClaudeCodeTraceContext {
  // info trace 唯一标识（32 位十六进制）
  traceId: string;
  // info span 唯一标识（16 位十六进制）
  spanId: string;
  // info 原始 traceparent 字符串
  traceparent?: string;
  // info 上下文创建时间戳（毫秒）
  createdAt: number;
}

// info Trace Bridge 配置
export interface TraceBridgeConfig {
  // info 监听端口（默认 0 自动分配）
  port?: number;
  // info 监听地址（默认 127.0.0.1）
  host?: string;
  // info 最大 body 字节数（默认 10MB）
  maxBodyBytes?: number;
  // info trace 上下文存活时间（毫秒，默认 30 分钟）
  contextTtlMs?: number;
  // info 是否要求 DEVELOPER_MODE 才允许启动（默认 true，显式配置开启时可关闭）
  requireDeveloperMode?: boolean;
}

// info Claude Code Trace Bridge 服务
// info 提供本地 HTTP 服务器接收 SDK OTLP 数据，并维护活跃 trace 上下文
export class ClaudeCodeTraceBridgeService {
  // info 静态单例引用
  private static instance: ClaudeCodeTraceBridgeService | null = null;

  // info HTTP 服务器实例
  private server: http.Server | null = null;

  // info 监听端口
  private port: number;

  // info 监听地址
  private host: string;

  // info 最大 body 字节数
  private maxBodyBytes: number;

  // info trace 上下文存活时间
  private contextTtlMs: number;

  // info 是否要求 DEVELOPER_MODE
  private requireDeveloperMode: boolean;

  // info 可选的 Bearer 令牌（启用后 OTLP 请求必须携带）
  private authToken?: string;

  // info OTLP 载荷解析器
  private readonly otlpAdapter = new ClaudeCodeOtlpAdapter();

  // info 活跃的 trace 上下文（traceparent → context）
  private activeContexts: Map<string, ClaudeCodeTraceContext> = new Map();

  // info OTLP 解析结果回调
  private onTraceData?: (data: ClaudeCodeOtlpParseResult) => void;

  // info 构造函数
  constructor(config?: TraceBridgeConfig) {
    this.port = config?.port ?? DEFAULT_PORT;
    this.host = config?.host ?? DEFAULT_HOST;
    this.maxBodyBytes = config?.maxBodyBytes ?? DEFAULT_MAX_BODY_BYTES;
    this.contextTtlMs = config?.contextTtlMs ?? DEFAULT_CONTEXT_TTL_MS;
    this.requireDeveloperMode = config?.requireDeveloperMode ?? true;
    // info 注册当前实例到静态引用
    ClaudeCodeTraceBridgeService.instance = this;
  }

  // info 获取当前启动的实例引用
  static getInstance(): ClaudeCodeTraceBridgeService | null {
    return ClaudeCodeTraceBridgeService.instance;
  }

  // info 启动 HTTP 服务器，返回实际监听的端口和主机
  // info requireDeveloperMode 为 false 时由调用方以显式配置（trace 偏好）作为启动门控
  async start(
    onTraceData?: (data: ClaudeCodeOtlpParseResult) => void,
    options?: { requireDeveloperMode?: boolean },
  ): Promise<{ port: number; host: string }> {
    const requireDeveloperMode =
      options?.requireDeveloperMode ?? this.requireDeveloperMode;

    // info developer mode 未启用（且未被显式配置豁免）时拒绝启动
    if (requireDeveloperMode && !this.isTraceModeEnabled()) {
      aiLogger.warn(
        '[TraceBridge] Developer mode 未启用，Trace Bridge 服务不会启动',
      );
      return { port: this.port, host: this.host };
    }

    // info 已有服务器在运行则直接返回
    if (this.server) {
      return { port: this.port, host: this.host };
    }

    // info 保存 trace 数据回调
    this.onTraceData = onTraceData;

    return new Promise<{ port: number; host: string }>((resolve, reject) => {
      // info 创建 HTTP 服务器
      const server = http.createServer((req, res) => {
        // info 异步处理请求，异常不影响服务存活
        this.handleRequest(req, res).catch((err: unknown) => {
          aiLogger.error('[TraceBridge] 请求处理异常', err);
          // info 异常时返回 500
          if (!res.headersSent) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'internal error' }));
          }
        });
      });

      // info 服务器错误事件处理
      server.on('error', (err: unknown) => {
        aiLogger.error('[TraceBridge] 服务器错误', err);
        reject(err);
      });

      // info 开始监听指定端口和主机
      server.listen(this.port, this.host, () => {
        // info 读取实际监听地址
        const address = server.address();
        const actualPort =
          typeof address === 'object' && address ? address.port : this.port;
        this.port = actualPort;
        this.server = server;
        aiLogger.info(
          `[TraceBridge] 服务已启动，监听 http://${this.host}:${actualPort}`,
        );
        resolve({ port: actualPort, host: this.host });
      });
    });
  }

  // info 停止 HTTP 服务器并清理上下文
  async stop(): Promise<void> {
    // info 清理活跃上下文
    this.activeContexts.clear();

    // info 没有运行中的服务器直接返回
    if (!this.server) {
      return;
    }

    await new Promise<void>((resolve) => {
      this.server?.close(() => {
        aiLogger.info('[TraceBridge] 服务已停止');
        resolve();
      });
    });

    this.server = null;
    this.onTraceData = undefined;
  }

  // info 判断服务是否正在运行
  isRunning(): boolean {
    return this.server !== null && this.server.listening;
  }

  // info 返回当前监听端口（未启动时为 undefined）
  getPort(): number | undefined {
    if (!this.server) {
      return undefined;
    }
    return this.port;
  }

  // info 启用本机 OTLP 鉴权并返回令牌（幂等）
  enableAuth(): string {
    if (!this.authToken) {
      this.authToken = randomUUID();
    }
    return this.authToken;
  }

  // info 返回当前鉴权令牌（未启用时 undefined）
  getAuthToken(): string | undefined {
    return this.authToken;
  }

  // info 获取指定 traceparent 对应的 trace 上下文
  getTraceContext(
    traceparent: string,
  ): ClaudeCodeTraceContext | undefined {
    // info 顺便清理过期上下文
    this.sweepExpiredContexts();
    return this.activeContexts.get(traceparent);
  }

  // info 获取 trace 环境变量
  // info 返回完整的 OTLP 追踪环境变量集
  // info 包括：OTLP endpoint、trace 导出器、协议、telemetry 开关、日志级别等
  getTraceEnvVars(options?: { traceparent?: string }): Record<string, string> {
    if (!this.isRunning()) {
      return {};
    }

    const endpoint = `http://${this.host}:${this.port}`;
    const env: Record<string, string> = {};

    // 基础 OTLP 配置
    env.OTEL_EXPORTER_OTLP_ENDPOINT = endpoint;
    env.OTEL_SERVICE_NAME = 'claude-code-session';
    env.OTEL_TRACES_EXPORTER = 'otlp';
    env.OTEL_EXPORTER_OTLP_PROTOCOL = 'http/protobuf';
    // info 启用鉴权时注入 Bearer 头，阻止本机其他进程写入
    if (this.authToken) {
      env.OTEL_EXPORTER_OTLP_HEADERS = `authorization=Bearer ${this.authToken}`;
    }

    // 启用 Claude Code SDK telemetry
    env.CLAUDE_CODE_ENABLE_TELEMETRY = 'true';
    env.CLAUDE_CODE_ENHANCED_TELEMETRY_BETA = 'true';

    // 详细追踪配置
    env.ENABLE_BETA_TRACING_DETAILED = 'true';
    env.BETA_TRACING_ENDPOINT = endpoint;

    // OTel 日志级别
    env.OTEL_LOG_USER_PROMPTS = 'true';
    env.OTEL_LOG_TOOL_DETAILS = 'true';
    env.OTEL_LOG_TOOL_CONTENT = 'true';
    env.OTEL_LOG_RAW_API_BODIES = 'true';

    // W3C traceparent 传播
    if (options?.traceparent) {
      env.TRACEPARENT = options.traceparent;
    }

    // 原有配置（实验性 agent teams 和工具搜索）
    env.CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS = '1';
    env.ENABLE_TOOL_SEARCH = 'auto';

    return env;
  }

  // info 处理单个 HTTP 请求
  private async handleRequest(
    req: http.IncomingMessage,
    res: http.ServerResponse,
  ): Promise<void> {
    // info 路径路由，解析 URL 路径
    const url = req.url ?? '/';
    const path = url.split('?')[0];

    // info 健康检查端点
    if (path === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, running: true }));
      return;
    }

    // info 仅接受 /v1/traces 和 /v1/logs 路径
    if (path !== '/v1/traces' && path !== '/v1/logs') {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'not found' }));
      return;
    }

    // info 启用鉴权后校验 Bearer 头，拒绝本机其他进程写入
    if (this.authToken) {
      const authorization = req.headers['authorization'] ?? '';
      if (authorization !== `Bearer ${this.authToken}`) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'unauthorized' }));
        return;
      }
    }

    // info 读取 Content-Type 并校验白名单
    const contentType = (req.headers['content-type'] ?? '').toLowerCase();
    const baseContentType = contentType.split(';')[0].trim();
    if (!ALLOWED_CONTENT_TYPES.has(baseContentType)) {
      res.writeHead(415, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'unsupported content type' }));
      return;
    }

    // info 读取 Content-Length 并做第一道 gzip 炸弹防护
    const declaredLength = req.headers['content-length'];
    if (
      typeof declaredLength === 'string' &&
      parseInt(declaredLength, 10) > this.maxBodyBytes
    ) {
      res.writeHead(413, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'payload too large' }));
      return;
    }

    // info 检查 Content-Encoding 是否为 gzip
    const contentEncoding = (req.headers['content-encoding'] as string) ?? '';
    let body: string;
    if (contentEncoding.includes('gzip')) {
      // info 解压缩 gzip 数据
      const gunzip = createGunzip();
      const decompressed = await new Promise<Buffer>((resolve, reject) => {
        const chunks: Buffer[] = [];
        req.pipe(gunzip)
          .on('data', (chunk: Buffer) => chunks.push(chunk))
          .on('end', () => resolve(Buffer.concat(chunks)))
          .on('error', reject);
      });
      body = decompressed.toString('utf-8');
    } else {
      // info 读取原始 body
      body = await new Promise<string>((resolve, reject) => {
        const chunks: Buffer[] = [];
        req.on('data', (chunk: Buffer) => chunks.push(chunk))
          .on('end', () => resolve(Buffer.concat(chunks).toString('utf-8')))
          .on('error', reject);
      });
    }

    // info 检查 payload 大小
    if (body.length > MAX_PAYLOAD_SIZE) {
      res.writeHead(413, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Payload too large' }));
      return;
    }

    // info 提取 traceparent 头（取数组首个元素）
    const traceparentHeader = req.headers['traceparent'];
    const traceparent = Array.isArray(traceparentHeader)
      ? traceparentHeader[0]
      : traceparentHeader;

    // info 格式合法时存储上下文
    if (traceparent && TRACEPARENT_REGEX.test(traceparent)) {
      const parts = traceparent.split('-');
      // info parts[0]=traceId, parts[1]=spanId, parts[2]=flags
      const ctx: ClaudeCodeTraceContext = {
        traceId: parts[0],
        spanId: parts[1],
        traceparent,
        createdAt: Date.now(),
      };
      this.activeContexts.set(traceparent, ctx);
      // info 存入新上下文后清理过期项
      this.sweepExpiredContexts();
    }

    // info 解析 OTLP JSON 并触发回调（解析失败由适配器记录，不影响响应）
    const bodyStr = body.toString();
    const parsed = this.otlpAdapter.parse(bodyStr);
    this.onTraceData?.(parsed);

    // info 返回 200 OK
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
  }

  // info 清理超过 contextTtlMs 的上下文
  private sweepExpiredContexts(): void {
    const now = Date.now();
    for (const [key, ctx] of this.activeContexts) {
      if (now - ctx.createdAt > this.contextTtlMs) {
        this.activeContexts.delete(key);
      }
    }
  }

  // info 检查 developer mode 是否启用（非空且非 '0'）
  private isTraceModeEnabled(): boolean {
    const flag = process.env.DEVELOPER_MODE;
    return flag !== undefined && flag !== '' && flag !== '0';
  }

  // info 释放所有资源（停止 HTTP 服务器，清理上下文）
  // info 幂等操作，可多次调用
  dispose(): void {
    this.activeContexts.clear();
    this.onTraceData = undefined;
    if (this.server) {
      try {
        this.server.close();
      } catch {
        // info 忽略关闭异常
      }
      this.server = null;
    }
    aiLogger.info('[TraceBridge] 服务已释放');
  }
}

// info 单例引用
let traceBridgeInstance: ClaudeCodeTraceBridgeService | null = null;

// info 获取 ClaudeCodeTraceBridgeService 单例
// info 首次调用自动创建实例
export function getClaudeCodeTraceBridgeService(): ClaudeCodeTraceBridgeService {
  if (!traceBridgeInstance) {
    traceBridgeInstance = new ClaudeCodeTraceBridgeService();
  }
  return traceBridgeInstance;
}

// info 重置 ClaudeCodeTraceBridgeService 单例（用于测试和关闭流程）
export function resetClaudeCodeTraceBridgeService(): void {
  if (traceBridgeInstance) {
    traceBridgeInstance.dispose();
    traceBridgeInstance = null;
  }
}

// info 准备 OTLP trace 环境变量并注入到 SDK Options
// info 启动本地 trace bridge 服务，生成 OTLP endpoint 地址
// info 返回完整的 OTLP 追踪环境变量集，包括 telemetry 开关、日志级别等
// info 如果 trace bridge 未运行或 developer mode 未启用，返回 null
export function prepareTrace(options: {
  devMode?: boolean;
  port?: number;
  host?: string;
  traceparent?: string;
}): Promise<{
  env: Record<string, string>;
  serverUrl: string;
  tracer: ClaudeCodeTraceBridgeService;
} | null> {
  // 检查 developer mode
  const isDevMode = options.devMode ?? (process.env.DEVELOPER_MODE !== undefined && process.env.DEVELOPER_MODE !== '' && process.env.DEVELOPER_MODE !== '0');
  if (!isDevMode) {
    aiLogger.info('[prepareTrace] Developer mode 未启用，跳过 trace 准备');
    return Promise.resolve(null);
  }

  // 创建 Trace Bridge 实例
  const tracer = new ClaudeCodeTraceBridgeService({
    port: options.port,
    host: options.host,
  });

  // 启动服务
  return tracer.start().then(({ port, host }) => {
    const serverUrl = `http://${host}:${port}`;
    return {
      env: tracer.getTraceEnvVars({ traceparent: options.traceparent }),
      serverUrl,
      tracer,
    };
  });
}
