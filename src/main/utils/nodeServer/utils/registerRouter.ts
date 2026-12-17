import { Router } from 'express';
import { BrowserWindow } from 'electron';
import {
  NodeIPCServerUrl,
  RequestRequestEnum,
  SourceEnum,
} from '../consts/router';
import { Header } from '../../../../renderer/src/consts/request';
import {
  LogicStrategyPattern,
  NeedCustomPostRequestUrl,
  PostType,
} from '../router';
import { store } from '../io/index';
import windowClass from '../mainWindow';
import {
  redactSensitiveInfo,
  isAppError,
  extractErrorCode,
  isAuthError,
  isToolError,
} from '../../ai/errors';
import { errorLogger } from '../../logger';
import { samplePerfAsync } from '../../aiRuntime/perf/perfSampling';
import { buildRpcPerfDimensions } from '../../aiRuntime/perf/perfDimensions';
import { StoreApi } from 'src/main/preload';

type ErrorResponseBody = {
  code: string;
  message: string;
};

/** 错误响应附带的诊断上下文：记录路由、方法与线程标识，用于错误日志定位 */
export type ErrorRouteContext = {
  /** 请求路由路径 */
  route?: string;
  /** 请求方法（post/get） */
  method?: string;
  /** 线程 id（若请求体或查询参数携带） */
  threadId?: string;
};

/** 从请求体中提取线程 id（仅用于错误上下文，不参与业务逻辑） */
const extractThreadIdFromRequest = (req: unknown): string | undefined => {
  const requestRecord = isRecord(req) ? req : undefined;
  const body = isRecord(requestRecord?.body) ? requestRecord.body : requestRecord;
  if (!body) return undefined;
  const directThreadId = body.threadId;
  if (typeof directThreadId === 'string' && directThreadId.length > 0) {
    return directThreadId;
  }
  // info /ide/chat/rpc 等包装请求：body.args[0] 或 body.args[0].threadId
  const bodyArgs = body.args;
  if (Array.isArray(bodyArgs) && bodyArgs.length > 0) {
    const first = bodyArgs[0];
    if (typeof first === 'string' && first.length > 0) {
      return first;
    }
    if (isRecord(first) && typeof first.threadId === 'string' && first.threadId.length > 0) {
      return first.threadId;
    }
  }
  return undefined;
};

/** 拼接错误日志上下文后缀：route / method / threadId，缺失字段省略 */
const formatRouteContextSuffix = (context: ErrorRouteContext | undefined): string => {
  if (!context) return '';
  const parts: string[] = [];
  if (context.route) parts.push(`route=${context.route}`);
  if (context.method) parts.push(`method=${context.method}`);
  if (context.threadId) parts.push(`thread=${context.threadId}`);
  return parts.length > 0 ? ` ${parts.join(' ')}` : '';
};

type ErrorWithMeta = {
  statusCode?: unknown;
  // info 兼容 SyncError 的 HTTP 状态字段
  httpStatus?: unknown;
  errorCode?: unknown;
  message?: unknown;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const pickString = (value: unknown): string | undefined =>
  typeof value === 'string' ? value : undefined;

const pickNumber = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;

const toErrorResponse = (
  err: unknown,
  routeContext?: ErrorRouteContext,
): { statusCode: number; body: ErrorResponseBody } => {
  const defaultBody: ErrorResponseBody = {
    code: 'SERVER_ERROR',
    message: '服务异常',
  };
  // 日志上下文后缀：把异常与具体请求路由、方法、线程关联起来
  const contextSuffix = formatRouteContextSuffix(routeContext);
  // 原始异常摘要：保留真实抛出值，避免统一「服务异常」掩盖根因
  const describeRawError = (): string => {
    if (typeof err === 'string') return redactSensitiveInfo(err);
    if (err instanceof Error) return redactSensitiveInfo(err.message || err.name || 'Error');
    try {
      const text = JSON.stringify(err);
      return redactSensitiveInfo(text ?? String(err));
    } catch {
      return redactSensitiveInfo(String(err));
    }
  };

  // 使用标准化的错误处理
  if (isAppError(err)) {
    // info 兼容 SyncError 的 httpStatus 字段与 AppError 的 statusCode 字段
    const statusCode =
      pickNumber((err as ErrorWithMeta).httpStatus) ?? err.statusCode ?? 500;
    const errorCode = err.code;
    const message = redactSensitiveInfo(err.message || defaultBody.message);
    const stack = err instanceof Error && err.stack ? ` stack=${redactSensitiveInfo(err.stack)}` : '';

    // 记录错误日志
    errorLogger.error(
      `[API_ERROR] code=${errorCode} status=${statusCode} message=${message}${contextSuffix}${stack}`,
    );

    return {
      statusCode,
      body: { code: errorCode, message },
    };
  }

  // 处理认证错误
  if (isAuthError(err)) {
    const message = redactSensitiveInfo(
      err instanceof Error ? err.message : '认证失败',
    );
    errorLogger.error(`[AUTH_ERROR] ${message}${contextSuffix}`);
    return {
      statusCode: 401,
      body: { code: 'AUTH_ERROR', message },
    };
  }

  // 处理工具错误
  if (isToolError(err)) {
    const message = redactSensitiveInfo(
      err instanceof Error ? err.message : '工具执行失败',
    );
    errorLogger.error(`[TOOL_ERROR] ${message}${contextSuffix}`);
    return {
      statusCode: 500,
      body: { code: 'TOOL_ERROR', message },
    };
  }

  if (err instanceof Error) {
    const meta = err as unknown as ErrorWithMeta;
    const statusCode = pickNumber(meta.statusCode) ?? 500;
    const errorCode = extractErrorCode(err);
    const message = redactSensitiveInfo(err.message || defaultBody.message);
    const stack = err.stack ? ` stack=${redactSensitiveInfo(err.stack)}` : '';

    // 记录错误日志
    errorLogger.error(
      `[API_ERROR] code=${errorCode} status=${statusCode} message=${message}${contextSuffix}${stack}`,
    );

    return {
      statusCode,
      body: { code: errorCode, message },
    };
  }

  if (typeof err === 'string') {
    errorLogger.error(
      `[API_ERROR] code=${defaultBody.code} status=500 message=${redactSensitiveInfo(err)}${contextSuffix}`,
    );
    return {
      statusCode: 500,
      body: { code: defaultBody.code, message: redactSensitiveInfo(err) },
    };
  }

  if (isRecord(err)) {
    const maybeMessage = pickString(err.message);
    const maybeCode = pickString(err.code);
    const statusCode = pickNumber((err as ErrorWithMeta).statusCode) ?? 500;
    if (maybeMessage) {
      errorLogger.error(
        `[API_ERROR] code=${maybeCode ?? defaultBody.code} status=${statusCode} message=${redactSensitiveInfo(maybeMessage)}${contextSuffix}`,
      );
      return {
        statusCode,
        body: {
          code: maybeCode ?? defaultBody.code,
          message: redactSensitiveInfo(maybeMessage),
        },
      };
    }

    try {
      const rawJson = describeRawError();
      errorLogger.error(
        `[API_ERROR] code=${defaultBody.code} status=${statusCode} message=${rawJson}${contextSuffix}`,
      );
      return {
        statusCode,
        body: {
          ...defaultBody,
          message: rawJson,
        },
      };
    } catch {
      errorLogger.error(
        `[API_ERROR] code=${defaultBody.code} status=${statusCode} message=${describeRawError()}${contextSuffix}`,
      );
      return { statusCode, body: defaultBody };
    }
  }

  // 未识别抛出值：记录原始值与路由上下文，避免「服务异常」无任何线索
  errorLogger.error(
    `[API_ERROR] code=${defaultBody.code} status=500 message=${describeRawError()}${contextSuffix}`,
  );
  return { statusCode: 500, body: defaultBody };
};

type RegisterRouterProps = {
  store: StoreApi;
  mainWindow: BrowserWindow;
  router: Router;
};

type IpcKey = keyof typeof NodeIPCServerUrl;

type RegisterRouterPostProps = {
  key: IpcKey;
} & RegisterRouterProps;

// info 从分页响应体中提取分页元数据
// info 兼容多种响应形态：{ list, total, page?, pageSize? }、{ data: { list, total, ... } }、{ chunks, total, ... }
// info 非分页响应返回 undefined，由调用方保持原有行为
const extractPaginationMeta = (
  data: unknown,
): { total: number; page?: number; pageSize?: number } | undefined => {
  const root = isRecord(data) ? data : undefined;
  if (!root) return undefined;
  const nested = isRecord(root.data) ? root.data : undefined;

  const hasList =
    Array.isArray(root.list) ||
    Array.isArray(nested?.list) ||
    Array.isArray(root.chunks);
  const total = pickNumber(root.total) ?? pickNumber(nested?.total);
  if (!hasList || total === undefined) return undefined;

  return {
    total,
    page: pickNumber(root.page) ?? pickNumber(nested?.page),
    pageSize: pickNumber(root.pageSize) ?? pickNumber(nested?.pageSize),
  };
};

const registerFunc = async (
  { key, ...datas }: RegisterRouterPostProps,
  type: RequestRequestEnum,
) => {
  const { router } = datas;

  const requestType = type.toLowerCase();
  // info 路由注册期即固定有界维度，避免逐请求重复归一化
  const perfDimensions = buildRpcPerfDimensions(NodeIPCServerUrl[key]);

  router?.[requestType as 'post' | 'get']?.(
    NodeIPCServerUrl[key],
    async (req, res) => {
      // 为 openclaw 路由禁用缓存，避免 304 响应
      if (NodeIPCServerUrl[key].startsWith('/openclaw/')) {
        res.set(
          'Cache-Control',
          'no-store, no-cache, must-revalidate, proxy-revalidate',
        );
        res.set('Pragma', 'no-cache');
        res.set('Expires', '0');
        res.set('Surrogate-Control', 'no-store');
      }

      try {
        const logic = LogicStrategyPattern[NodeIPCServerUrl[key]];
        // info 统一分发点按请求计时写入 rpc 指标；处理失败不写样本，避免污染 P95
        const data = await samplePerfAsync(
          'rpc',
          async () =>
            typeof logic === 'function'
              ? logic({
                  ...datas,
                  source: SourceEnum.Request,
                  requestBody: req,
                  responseBody: res,
                })
              : undefined,
          perfDimensions,
        );

        if (!res.headersSent) {
          if (data?.status === 'info') {
            res.status(410).json({
              message: data?.message || '前置项未匹配',
            });
          } else {
            // info 分页响应补充 x-pagination-* 响应头
            const pagination = extractPaginationMeta(data);
            if (pagination) {
              res.set(
                Header.Page,
                String(pagination.page ?? req.header(Header.Page) ?? 1),
              );
              res.set(
                Header.Size,
                String(pagination.pageSize ?? req.header(Header.Size) ?? 20),
              );
              res.set(Header.Total, String(pagination.total));
            }
            res.status(200).json(data);
          }
        }
      } catch (e) {
        // eslint-disable-next-line no-console
        console.log(e);

        const { statusCode, body } = toErrorResponse(e, {
          route: NodeIPCServerUrl[key],
          method: requestType,
          threadId: extractThreadIdFromRequest(req),
        });
        // info 防止 SSE 流式响应已发送后二次响应触发 ERR_HTTP_HEADERS_SENT
        if (!res.headersSent) {
          res.status(statusCode).json(body);
        }
      }
    },
  );
};

type RegisterOrBatchRegisterProps = {
  routerType: PostType;
} & RegisterRouterPostProps;

const registerOrBatchRegister = ({
  routerType,
  ...rest
}: RegisterOrBatchRegisterProps) => {
  if (Array.isArray(routerType)) {
    routerType.forEach((key: RequestRequestEnum) => {
      registerFunc(rest, key);
    });
    return;
  }
  registerFunc(rest, routerType);
};

// info 已注册的路由实例，避免同一 Router 重复注册
const registeredRouters = new WeakSet<Router>();

export const registerRouter = (router: Router) => {
  if (registeredRouters.has(router)) {
    return router;
  }

  registeredRouters.add(router);

  const registerKeys = Object.keys(NodeIPCServerUrl);

  registerKeys.forEach((registerKey) => {
    const key = registerKey as IpcKey;

    const routerType =
      NeedCustomPostRequestUrl[NodeIPCServerUrl[key]] ??
      RequestRequestEnum.Post;

    registerOrBatchRegister({
      routerType,
      key,
      store,
      mainWindow: windowClass.mainWindow as BrowserWindow,
      router,
    });
  });

  return router;
};
