import { Router } from 'express';
import { BrowserWindow } from 'electron';
import { NodeIPCServerUrl, SourceEnum } from '../consts/router';
import { LogicStrategyPattern } from '../router';
import { store } from '../io/index';
import windowClass from '../mainWindow';
import { totpLoginPageHtml } from '../server/auth/totpLoginPage';

// info 错误响应体类型
type ErrorResponseBody = {
  code: string;
  message: string;
};

// info 错误对象元信息类型
type ErrorWithMeta = {
  statusCode?: unknown;
  code?: unknown;
  message?: unknown;
};

// info 提取数字值
const pickNumber = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;

// info 提取字符串值
const pickString = (value: unknown): string | undefined =>
  typeof value === 'string' ? value : undefined;

// info 将错误标准化为响应体
const toErrorResponse = (error: unknown): { statusCode: number; body: ErrorResponseBody } => {
  if (error instanceof Error) {
    const meta = error as ErrorWithMeta;
    const statusCode = pickNumber(meta.statusCode) ?? 500;
    const code = pickString(meta.code) ?? error.name ?? 'SERVER_ERROR';

    return {
      statusCode,
      body: {
        code,
        message: error.message || '服务异常',
      },
    };
  }

  return {
    statusCode: 500,
    body: {
      code: 'SERVER_ERROR',
      message: '服务异常',
    },
  };
};

// info 调用 LogicStrategyPattern 中的处理函数（与 registerRouter/registerManageApiRouter 一致）
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const callLogic = async (url: NodeIPCServerUrl, req: any, res: any) => {
  const logic = LogicStrategyPattern[url];

  if (typeof logic !== 'function') {
    return undefined;
  }

  return await logic({
    store,
    mainWindow: windowClass.mainWindow as BrowserWindow,
    source: SourceEnum.Request,
    requestBody: req,
    responseBody: res,
  });
};

/**
 * 注册 TOTP 公开认证路由（根路径挂载，不经过 localNetworkCheck）
 * 包含：登录页、外部验证、状态查询
 * 挂载顺序需在 totpGateway 保护的路由之前，确保外部可访问
 */
export const registerTotpAuthRouter = (router: Router) => {
  // info TOTP 登录页（GET /totp-login）
  router.get('/totp-login', (_req, res) => {
    res.type('html').send(totpLoginPageHtml);
  });

  // info 外部访问 TOTP 验证（POST /auth/totp/validate）
  router.post(NodeIPCServerUrl.AuthTotpValidate, async (req, res) => {
    try {
      const data = await callLogic(NodeIPCServerUrl.AuthTotpValidate, req, res);

      if (!res.headersSent) {
        res.status(200).json(data);
      }
    } catch (e) {
      if (res.headersSent) {
        return;
      }

      const { statusCode, body } = toErrorResponse(e);
      res.status(statusCode).json(body);
    }
  });

  // info TOTP 状态查询（GET /auth/totp/status）
  router.get(NodeIPCServerUrl.AuthTotpStatus, async (_req, res) => {
    try {
      const data = await callLogic(NodeIPCServerUrl.AuthTotpStatus, _req, res);

      res.status(200).json(data);
    } catch (e) {
      const { statusCode, body } = toErrorResponse(e);
      res.status(statusCode).json(body);
    }
  });

  return router;
};
