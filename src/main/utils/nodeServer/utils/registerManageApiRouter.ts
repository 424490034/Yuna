import { Router } from 'express';
import { BrowserWindow } from 'electron';
import multer from 'multer';
import {
  NodeIPCServerUrl,
  RequestRequestEnum,
  SourceEnum,
} from '../consts/router';
import {
  LogicStrategyPattern,
  NeedCustomPostRequestUrl,
  PostType,
} from '../router';
import { ManageApiWhitelist } from '../consts/manageApi';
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

// info 错误响应体类型
type ErrorResponseBody = {
  code: string;
  message: string;
};

// info 错误对象元信息类型
type ErrorWithMeta = {
  statusCode?: unknown;
  errorCode?: unknown;
  message?: unknown;
};

// info 判断值是否为 Record 类型
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

// info 提取字符串值
const pickString = (value: unknown): string | undefined =>
  typeof value === 'string' ? value : undefined;

// info 提取数字值
const pickNumber = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;

// info 将错误标准化为响应体
const toErrorResponse = (
  err: unknown,
): { statusCode: number; body: ErrorResponseBody } => {
  const defaultBody: ErrorResponseBody = {
    code: 'SERVER_ERROR',
    message: '服务异常',
  };

  if (isAppError(err)) {
    const statusCode = err.statusCode ?? 500;
    const errorCode = err.code;
    const message = redactSensitiveInfo(err.message || defaultBody.message);

    errorLogger.error(
      `[MANAGE_API_ERROR] code=${errorCode} status=${statusCode} message=${message}`,
    );

    return {
      statusCode,
      body: { code: errorCode, message },
    };
  }

  if (isAuthError(err)) {
    const message = redactSensitiveInfo(
      err instanceof Error ? err.message : '认证失败',
    );
    errorLogger.error(`[MANAGE_AUTH_ERROR] ${message}`);
    return {
      statusCode: 401,
      body: { code: 'AUTH_ERROR', message },
    };
  }

  if (isToolError(err)) {
    const message = redactSensitiveInfo(
      err instanceof Error ? err.message : '工具执行失败',
    );
    errorLogger.error(`[MANAGE_TOOL_ERROR] ${message}`);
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

    errorLogger.error(
      `[MANAGE_API_ERROR] code=${errorCode} status=${statusCode} message=${message}`,
    );

    return {
      statusCode,
      body: { code: errorCode, message },
    };
  }

  if (typeof err === 'string') {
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
      return {
        statusCode,
        body: {
          code: maybeCode ?? defaultBody.code,
          message: redactSensitiveInfo(maybeMessage),
        },
      };
    }

    try {
      return {
        statusCode,
        body: {
          ...defaultBody,
          message: redactSensitiveInfo(JSON.stringify(err)),
        },
      };
    } catch {
      return { statusCode, body: defaultBody };
    }
  }

  return { statusCode: 500, body: defaultBody };
};

// info 为 manage-api 白名单中的每个 URL 注册路由（不挂 localNetworkCheck）
// info 复用已有 LogicStrategyPattern 处理函数，仅暴露安全子集
const registerManageRoute = (
  router: Router,
  url: string,
  requestTypes: PostType,
) => {
  const types = Array.isArray(requestTypes) ? requestTypes : [requestTypes];

  types.forEach((type) => {
    const requestType = type.toLowerCase();

    router[requestType as 'post' | 'get']?.(url, async (req, res) => {
      // info 为 openclaw 路由禁用缓存
      if (url.startsWith('/openclaw/')) {
        res.set(
          'Cache-Control',
          'no-store, no-cache, must-revalidate, proxy-revalidate',
        );
        res.set('Pragma', 'no-cache');
        res.set('Expires', '0');
        res.set('Surrogate-Control', 'no-store');
      }

      try {
        const logic = LogicStrategyPattern[url];
        const data = await (typeof logic === 'function'
          ? logic({
              store,
              mainWindow: windowClass.mainWindow as BrowserWindow,
              source: SourceEnum.Request,
              requestBody: req,
              responseBody: res,
            })
          : undefined);

        if (!res.headersSent) {
          if (data?.status === 'info') {
            res.status(410).json({
              message: data?.message || '前置项未匹配',
            });
          } else {
            res.status(200).json(data);
          }
        }
      } catch (e) {
        // eslint-disable-next-line no-console
        console.log(e);

        const { statusCode, body } = toErrorResponse(e);
        res.status(statusCode).json(body);
      }
    });
  });
};

// info 文件上传中间件（内存存储，单次最多 20 个文件，单文件最大 200MB）
const uploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 200 * 1024 * 1024,
    files: 20,
  },
});

// info 注册 manage-api 路由（不受 localNetworkCheck 限制，免鉴权对外访问）
export const registerManageApiRouter = (router: Router) => {
  ManageApiWhitelist.forEach((url) => {
    // info 查询该 URL 支持的请求方式，默认 POST
    const requestTypes =
      NeedCustomPostRequestUrl[url] ?? RequestRequestEnum.Post;

    // info 文件上传路由单独挂载 multer 中间件解析 multipart/form-data
    if (url === NodeIPCServerUrl.CommonFilesUpload) {
      router.post(
        url,
        uploadMiddleware.array('files', 20),
        async (req, res) => {
          try {
            const logic = LogicStrategyPattern[url];
            const data = await (typeof logic === 'function'
              ? logic({
                  store,
                  mainWindow: windowClass.mainWindow as BrowserWindow,
                  source: SourceEnum.Request,
                  requestBody: req,
                  responseBody: res,
                })
              : undefined);

            if (!res.headersSent) {
              res.status(200).json(data);
            }
          } catch (e) {
            const { statusCode, body } = toErrorResponse(e);
            res.status(statusCode).json(body);
          }
        },
      );
      return;
    }

    registerManageRoute(router, url, requestTypes);
  });

  return router;
};
