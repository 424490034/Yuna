import { Router } from 'express';
import { BrowserWindow } from 'electron';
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
import { StoreApi } from 'src/main/preload';

type ErrorResponseBody = {
  code: string;
  message: string;
};

type ErrorWithMeta = {
  statusCode?: unknown;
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
): { statusCode: number; body: ErrorResponseBody } => {
  const defaultBody: ErrorResponseBody = {
    code: 'SERVER_ERROR',
    message: '服务异常',
  };

  // 使用标准化的错误处理
  if (isAppError(err)) {
    const statusCode = err.statusCode ?? 500;
    const errorCode = err.code;
    const message = redactSensitiveInfo(err.message || defaultBody.message);

    // 记录错误日志
    errorLogger.error(
      `[API_ERROR] code=${errorCode} status=${statusCode} message=${message}`,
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
    errorLogger.error(`[AUTH_ERROR] ${message}`);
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
    errorLogger.error(`[TOOL_ERROR] ${message}`);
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

    // 记录错误日志
    errorLogger.error(
      `[API_ERROR] code=${errorCode} status=${statusCode} message=${message}`,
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

type RegisterRouterProps = {
  store: StoreApi;
  mainWindow: BrowserWindow;
  router: Router;
};

type IpcKey = keyof typeof NodeIPCServerUrl;

type RegisterRouterPostProps = {
  key: IpcKey;
} & RegisterRouterProps;

const registerFunc = async (
  { key, ...datas }: RegisterRouterPostProps,
  type: RequestRequestEnum,
) => {
  const { router } = datas;

  const requestType = type.toLowerCase();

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
        const data = await (
          typeof logic === 'function'
            ? logic({
                ...datas,
                source: SourceEnum.Request,
                requestBody: req,
                responseBody: res,
              })
            : undefined
        );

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

export const registerRouter = (router: Router) => {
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
