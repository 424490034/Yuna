import {
  Router,
  type NextFunction,
  type Request,
  type RequestHandler,
  type Response,
} from 'express';
import { HttpError } from '../core/errors';
import { describeAuthCapabilities } from '../auth/capabilities';
import { PairingError } from '../auth/pairing';
import { LdapError } from '../auth/ldap/client';
import { OidcError } from '../auth/oidc/discovery';
import {
  createDevicePrincipal,
  createOperatorPrincipal,
  toPrincipalSummary,
  type Principal,
} from '../auth/principal';
import { canManageSessions, hasAnyRole } from '../auth/roles';
import {
  buildClearSessionCookie,
  buildSessionCookie,
  readSessionCookie,
} from '../auth/session/cookies';
import type { SessionRecord } from '../auth/session/sessionStore';
import { LoginDeniedError, type HeadlessAuthRuntime } from '../auth/runtime';
import { asyncHandler } from '../middleware/asyncHandler';
import {
  readPrincipal,
  readRequestToken,
  tokensMatch,
} from '../middleware/auth';
import {
  createRateLimitMiddleware,
  recordRateLimitFailure,
  recordRateLimitSuccess,
  type RateLimitScope,
  type SecurityRuntime,
} from '../middleware/rateLimit';
import type { RouteDeps } from './deps';
import {
  readBodyObject,
  readOptionalString,
  readRequiredString,
} from './validation';

/**
 * 读取路径参数
 * @param value 原始值
 * @returns 字符串
 */
const readPathParam = (value: unknown): string => {
  if (typeof value === 'string') {
    return value;
  }
  if (Array.isArray(value) && typeof value[0] === 'string') {
    return value[0];
  }
  return '';
};

/** 来源错误转为 HTTP 错误 */
const toHttpError = (error: unknown): never => {
  if (error instanceof PairingError) {
    throw new HttpError(error.status, 'PAIRING_ERROR', error.message);
  }
  throw error;
};

/**
 * 映射 OIDC 错误状态码
 * @param error OIDC 错误
 * @returns HTTP 状态码
 */
const oidcErrorStatus = (error: OidcError): number =>
  error.code.startsWith('OIDC_TLS_') ? 502 : 401;

/** 获取认证运行时 */
const requireAuth = (deps: RouteDeps) => {
  if (!deps.auth) {
    throw new HttpError(503, 'AUTH_UNAVAILABLE', '认证运行时未就绪');
  }
  return deps.auth;
};

/**
 * 生成作用域限流中间件
 * @param security 安全运行时
 * @param scope 作用域
 * @returns 中间件列表
 */
const rateLimiters = (
  security: SecurityRuntime | undefined,
  scope: RateLimitScope,
): RequestHandler[] => {
  if (!security || !security.config.rateLimit.enabled) {
    return [];
  }
  return [
    createRateLimitMiddleware({
      limiter: security[scope],
      scope,
      audit: security.audit,
    }),
  ];
};

/** 读取请求身份（公开路由自行解析） */
const resolvePrincipal = (
  req: Request,
  deps: RouteDeps,
  services?: HeadlessAuthRuntime,
): Principal | null => {
  const tenantId = services?.config.tenantId ?? 'default';
  const token = readRequestToken(req);
  if (token) {
    if (deps.config.authToken && tokensMatch(deps.config.authToken, token)) {
      return createOperatorPrincipal('operator-token', tenantId);
    }
    if (deps.auth?.deviceTokens.verify(token)) {
      return createDevicePrincipal({
        id: 'device:paired',
        name: 'paired-device',
        tenantId,
      });
    }
  }
  if (services) {
    const sessionToken = readSessionCookie(req, services.config.cookie.name);
    if (sessionToken) {
      return services.sessions.resolve(sessionToken);
    }
  }
  if (!deps.config.authToken && deps.config.bindLoopback && !token) {
    return createOperatorPrincipal('loopback', tenantId);
  }
  return null;
};

/** 记录审计失败不影响主流程 */
const audit = (
  services: HeadlessAuthRuntime | undefined,
  input: Parameters<HeadlessAuthRuntime['audit']['append']>[0],
): void => {
  if (!services) {
    return;
  }
  void services.audit.append(input).catch(() => undefined);
};

/** 会话摘要 */
const toSessionSummary = (
  record: SessionRecord,
  currentSessionId: string,
): Record<string, unknown> => ({
  id: record.id,
  provider: record.provider,
  username: record.username,
  tenantId: record.tenantId,
  createdAt: record.createdAt,
  lastSeenAt: record.lastSeenAt,
  expiresAt: record.expiresAt,
  ip: record.ip,
  userAgent: record.userAgent,
  current: record.id === currentSessionId,
});

/**
 * 查找会话记录
 * @param services 认证运行时
 * @param id 会话主键
 * @returns 会话记录或 null
 */
const findSession = (
  services: HeadlessAuthRuntime,
  id: string,
): SessionRecord | null => {
  if (!id) {
    return null;
  }
  return services.sessions.listAll().find((item) => item.id === id) ?? null;
};

/**
 * 解析当前会话记录
 * @param services 认证运行时
 * @param req 请求
 * @returns 会话记录或 null
 */
const resolveCurrentSession = (
  services: HeadlessAuthRuntime,
  req: Request,
): SessionRecord | null => {
  const token = readSessionCookie(req, services.config.cookie.name);
  return token ? services.sessions.getByToken(token) : null;
};

/** 登录失败审计 */
const auditLoginFailure = (
  services: HeadlessAuthRuntime | undefined,
  req: Request,
  provider: 'oidc' | 'ldap' | 'operator',
  reason: string,
): void => {
  audit(services, {
    action: 'login.failure',
    outcome: 'failure',
    ip: req.ip ?? '',
    userAgent: req.header('user-agent') ?? '',
    target: provider,
    detail: { provider, reason },
  });
};

/**
 * 创建公开认证路由
 * @param deps 路由依赖
 * @param services 认证运行时
 * @returns 路由实例
 */
export const createPublicAuthRouter = (
  deps: RouteDeps,
  services?: HeadlessAuthRuntime,
  security?: SecurityRuntime,
): Router => {
  const router = Router();

  router.get('/auth/status', (_req, res) => {
    res.status(200).json({
      auth: {
        required: Boolean(deps.config.authToken) || !deps.config.bindLoopback,
        tlsEnabled: Boolean(deps.config.tlsCertFile && deps.config.tlsKeyFile),
        pairingEnabled: Boolean(deps.auth),
        sessionEnabled: Boolean(services),
        oidcEnabled: Boolean(services?.oidc),
        ldapEnabled: Boolean(services?.ldap),
      },
    });
  });

  router.get('/auth/providers', (_req, res) => {
    res.status(200).json({
      providers: {
        oidc: Boolean(services?.oidc),
        ldap: Boolean(services?.ldap),
        session: Boolean(services),
        device: Boolean(deps.auth),
        scim: false,
        directorySync: false,
      },
    });
  });

  router.get('/auth/capabilities', (_req, res) => {
    if (!services) {
      throw new HttpError(503, 'AUTH_UNAVAILABLE', '会话服务未启用');
    }
    res.status(200).json(describeAuthCapabilities(services.config));
  });

  router.post(
    '/auth/operator/login',
    ...rateLimiters(security, 'login'),
    asyncHandler(async (req, res) => {
      if (!services) {
        throw new HttpError(503, 'AUTH_UNAVAILABLE', '会话服务未启用');
      }
      if (!deps.config.authToken) {
        throw new HttpError(
          503,
          'OPERATOR_TOKEN_NOT_CONFIGURED',
          '操作员令牌未配置',
        );
      }
      const body = readBodyObject(req.body);
      const token = readRequiredString(body.token, 'token');
      if (!tokensMatch(deps.config.authToken, token)) {
        auditLoginFailure(services, req, 'operator', 'invalid-token');
        recordRateLimitFailure(res);
        throw new HttpError(401, 'UNAUTHORIZED', '操作员令牌无效');
      }
      const issued = services.issueOperatorSession({
        ip: req.ip ?? '',
        userAgent: req.header('user-agent') ?? '',
      });
      res.setHeader(
        'Set-Cookie',
        buildSessionCookie(issued.token, services.config.cookie),
      );
      audit(services, {
        action: 'login.success',
        outcome: 'success',
        principal: {
          id: issued.principal.id,
          kind: issued.principal.kind,
          username: issued.principal.username,
          tenantId: issued.principal.tenantId,
        },
        ip: req.ip ?? '',
        userAgent: req.header('user-agent') ?? '',
        target: 'operator',
      });
      recordRateLimitSuccess(res);
      res.status(200).json({
        principal: toPrincipalSummary(issued.principal),
        expiresAt: issued.record.expiresAt,
      });
    }),
  );

  router.get('/auth/session', (req, res) => {
    const principal = resolvePrincipal(req, deps, services);
    if (!principal) {
      res.status(401).json({
        error: { code: 'UNAUTHORIZED', message: '会话不存在或已过期' },
      });
      return;
    }
    res.status(200).json({ principal: toPrincipalSummary(principal) });
  });

  router.get(
    '/auth/oidc/login',
    ...rateLimiters(security, 'login'),
    asyncHandler(async (req, res) => {
      if (!services?.oidc) {
        throw new HttpError(404, 'OIDC_DISABLED', 'OIDC 登录未启用');
      }
      const returnTo =
        typeof req.query.returnTo === 'string' ? req.query.returnTo : undefined;
      const request = await services.oidc.authorizationRequest({ returnTo });
      res.status(302).setHeader('Location', request.url);
      res.end();
    }),
  );

  router.get(
    '/auth/oidc/callback',
    ...rateLimiters(security, 'login'),
    asyncHandler(async (req, res) => {
      if (!services?.oidc) {
        throw new HttpError(404, 'OIDC_DISABLED', 'OIDC 登录未启用');
      }
      const code = typeof req.query.code === 'string' ? req.query.code : '';
      const state = typeof req.query.state === 'string' ? req.query.state : '';
      const error = typeof req.query.error === 'string' ? req.query.error : '';
      try {
        const result = await services.oidc.handleCallback({ code, state, error });
        const issued = services.issueSession(result.identity, {
          ip: req.ip ?? '',
          userAgent: req.header('user-agent') ?? '',
          idToken: result.idToken,
          refreshToken: result.refreshToken,
          accessTokenExpiresAt: result.accessTokenExpiresAt,
        });
        res.setHeader(
          'Set-Cookie',
          buildSessionCookie(issued.token, services.config.cookie),
        );
        audit(services, {
          action: 'login.success',
          outcome: 'success',
          principal: {
            id: issued.principal.id,
            kind: issued.principal.kind,
            username: issued.principal.username,
            tenantId: issued.principal.tenantId,
          },
          ip: req.ip ?? '',
          userAgent: req.header('user-agent') ?? '',
          target: 'oidc',
        });
        recordRateLimitSuccess(res);
        res.status(302).setHeader('Location', result.returnTo || '/');
        res.end();
      } catch (caught) {
        const reason = caught instanceof OidcError ? caught.code : 'OIDC_LOGIN_FAILED';
        auditLoginFailure(services, req, 'oidc', reason);
        recordRateLimitFailure(res);
        if (caught instanceof LoginDeniedError) {
          throw new HttpError(403, caught.code, caught.message);
        }
        if (caught instanceof OidcError) {
          throw new HttpError(oidcErrorStatus(caught), caught.code, caught.message);
        }
        throw caught;
      }
    }),
  );

  router.post(
    '/auth/ldap/login',
    ...rateLimiters(security, 'login'),
    asyncHandler(async (req, res) => {
      if (!services?.ldap) {
        throw new HttpError(404, 'LDAP_DISABLED', 'LDAP 登录未启用');
      }
      const body = readBodyObject(req.body);
      const username = readRequiredString(body.username, 'username');
      if (typeof body.password !== 'string' || !body.password) {
        throw new HttpError(400, 'INVALID_BODY', 'password 必须为非空字符串');
      }
      const password = body.password;
      try {
        const identity = await services.ldap.authenticate({
          username,
          password,
        });
        const issued = services.issueSession(identity, {
          ip: req.ip ?? '',
          userAgent: req.header('user-agent') ?? '',
        });
        res.setHeader(
          'Set-Cookie',
          buildSessionCookie(issued.token, services.config.cookie),
        );
        audit(services, {
          action: 'login.success',
          outcome: 'success',
          principal: {
            id: issued.principal.id,
            kind: issued.principal.kind,
            username: issued.principal.username,
            tenantId: issued.principal.tenantId,
          },
          ip: req.ip ?? '',
          userAgent: req.header('user-agent') ?? '',
          target: 'ldap',
        });
        recordRateLimitSuccess(res);
        res.status(200).json({
          principal: toPrincipalSummary(issued.principal),
          expiresAt: issued.record.expiresAt,
        });
      } catch (caught) {
        auditLoginFailure(
          services,
          req,
          'ldap',
          caught instanceof LdapError ? caught.code : 'LDAP_LOGIN_FAILED',
        );
        recordRateLimitFailure(res);
        if (caught instanceof LoginDeniedError) {
          throw new HttpError(403, caught.code, caught.message);
        }
        if (caught instanceof LdapError) {
          const status =
            caught.code === 'LDAP_INVALID_CREDENTIALS'
              ? 401
              : caught.code === 'LDAP_TIMEOUT'
                ? 504
                : 502;
          throw new HttpError(status, caught.code, caught.message);
        }
        throw caught;
      }
    }),
  );

  router.post(
    '/auth/refresh',
    ...rateLimiters(security, 'login'),
    asyncHandler(async (req, res) => {
      if (!services) {
        throw new HttpError(503, 'AUTH_UNAVAILABLE', '会话服务未启用');
      }
      const token = readSessionCookie(req, services.config.cookie.name);
      const record = token ? services.sessions.getByToken(token) : null;
      if (!record) {
        throw new HttpError(401, 'UNAUTHORIZED', '会话不存在或已过期');
      }
      if (record.provider !== 'oidc' || !services.oidc) {
        throw new HttpError(400, 'REFRESH_UNSUPPORTED', '当前会话不支持刷新');
      }
      if (!record.refreshToken) {
        throw new HttpError(
          401,
          'OIDC_REFRESH_TOKEN_MISSING',
          '会话缺少刷新令牌，请重新登录',
        );
      }
      try {
        const refreshed = await services.oidc.refresh({
          refreshToken: record.refreshToken,
          idToken: record.idToken,
        });
        if (
          record.subject &&
          refreshed.identity.subject !== record.subject
        ) {
          throw new HttpError(
            401,
            'OIDC_SUBJECT_MISMATCH',
            '刷新令牌主体与原会话不一致',
          );
        }
        const issued = services.issueSession(refreshed.identity, {
          ip: req.ip ?? '',
          userAgent: req.header('user-agent') ?? '',
          idToken: refreshed.idToken,
          refreshToken: refreshed.refreshToken,
          accessTokenExpiresAt: refreshed.accessTokenExpiresAt,
        });
        services.sessions.revoke(record.id);
        res.setHeader(
          'Set-Cookie',
          buildSessionCookie(issued.token, services.config.cookie),
        );
        audit(services, {
          action: 'session.refresh',
          outcome: 'success',
          principal: {
            id: issued.principal.id,
            kind: issued.principal.kind,
            username: issued.principal.username,
            tenantId: issued.principal.tenantId,
          },
          ip: req.ip ?? '',
          userAgent: req.header('user-agent') ?? '',
          target: record.id,
        });
        recordRateLimitSuccess(res);
        res.status(200).json({
          principal: toPrincipalSummary(issued.principal),
          expiresAt: issued.record.expiresAt,
        });
      } catch (caught) {
        auditLoginFailure(
          services,
          req,
          'oidc',
          caught instanceof OidcError ? caught.code : 'OIDC_REFRESH_FAILED',
        );
        recordRateLimitFailure(res);
        services.sessions.revoke(record.id);
        res.setHeader(
          'Set-Cookie',
          buildClearSessionCookie(services.config.cookie),
        );
        if (caught instanceof LoginDeniedError) {
          throw new HttpError(403, caught.code, caught.message);
        }
        if (caught instanceof OidcError) {
          throw new HttpError(
            oidcErrorStatus(caught),
            caught.code,
            caught.message,
          );
        }
        throw caught;
      }
    }),
  );

  router.post(
    '/auth/logout',
    asyncHandler(async (req, res) => {
      if (!services) {
        res.status(200).json({ loggedOut: true, url: null });
        return;
      }
      const cookieName = services.config.cookie.name;
      const token = readSessionCookie(req, cookieName);
      let logoutUrl: string | null = null;
      if (token) {
        const record = services.sessions.getByToken(token);
        const principal = services.sessions.resolve(token);
        if (principal) {
          audit(services, {
            action: 'logout',
            outcome: 'success',
            principal: {
              id: principal.id,
              kind: principal.kind,
              username: principal.username,
              tenantId: principal.tenantId,
            },
            ip: req.ip ?? '',
            userAgent: req.header('user-agent') ?? '',
            target: 'session',
          });
        }
        if (services.oidc && record?.refreshToken) {
          await services.oidc.revoke(record.refreshToken).catch(() => false);
        }
        services.sessions.revokeByToken(token);
        if (services.oidc && record?.idToken) {
          try {
            logoutUrl = await services.oidc.logoutUrl(record.idToken);
          } catch {
            logoutUrl = null;
          }
        }
      }
      res.setHeader(
        'Set-Cookie',
        buildClearSessionCookie(services.config.cookie),
      );
      res.status(200).json({ loggedOut: true, url: logoutUrl });
    }),
  );

  router.post(
    '/auth/pair/request',
    ...rateLimiters(security, 'pairing'),
    asyncHandler(async (req, res) => {
      const auth = requireAuth(deps);
      const body = readBodyObject(req.body);
      try {
        const request = auth.pairing.request({
          clientName: readOptionalString(body.clientName, 'clientName') ?? 'device',
          deviceId: readOptionalString(body.deviceId, 'deviceId'),
        });
        recordRateLimitSuccess(res);
        res.status(201).json({
          requestId: request.requestId,
          userCode: request.userCode,
          expiresAt: request.expiresAt,
          interval: 2,
        });
      } catch (error) {
        recordRateLimitFailure(res);
        return toHttpError(error);
      }
    }),
  );

  router.post(
    '/auth/pair/poll',
    ...rateLimiters(security, 'pairing'),
    asyncHandler(async (req, res) => {
      const auth = requireAuth(deps);
      const body = readBodyObject(req.body);
      try {
        const result = auth.pairing.poll(readRequiredString(body.requestId, 'requestId'));
        recordRateLimitSuccess(res);
        res.status(200).json(result);
      } catch (error) {
        recordRateLimitFailure(res);
        return toHttpError(error);
      }
    }),
  );

  return router;
};

/**
 * 创建受保护认证路由
 * @param deps 路由依赖
 * @param services 认证运行时
 * @returns 路由实例
 */
export const createAuthRouter = (
  deps: RouteDeps,
  services?: HeadlessAuthRuntime,
  security?: SecurityRuntime,
): Router => {
  const router = Router();

  /** 配对与设备管理仅限操作员或管理员 */
  const requireOperator = (
    req: Request,
    res: Response,
    next: NextFunction,
  ): void => {
    const principal = readPrincipal(res);
    const rawToken = readRequestToken(req);
    const tokenOperator =
      Boolean(deps.config.authToken) &&
      tokensMatch(deps.config.authToken, rawToken);
    if (
      tokenOperator ||
      (principal && hasAnyRole(principal.roles, ['operator', 'admin']))
    ) {
      next();
      return;
    }
    if (!deps.config.authToken) {
      res.status(503).json({
        error: {
          code: 'OPERATOR_TOKEN_NOT_CONFIGURED',
          message: '设备管理需要先配置操作员令牌',
        },
      });
      return;
    }
    res.status(401).json({
      error: { code: 'UNAUTHORIZED', message: '需要操作员令牌' },
    });
  };

  router.use('/auth/pair', requireOperator);
  router.use('/auth/devices', requireOperator);

  router.get('/auth/pair/pending', (_req, res) => {
    const auth = requireAuth(deps);
    res.status(200).json({ requests: auth.pairing.listPending() });
  });

  router.post(
    '/auth/pair/approve',
    ...rateLimiters(security, 'pairing'),
    asyncHandler(async (req, res) => {
      const auth = requireAuth(deps);
      const body = readBodyObject(req.body);
      const requestId = readRequiredString(body.requestId, 'requestId');
      const approve = body.approve !== false;
      try {
        const result = approve
          ? auth.pairing.approve(requestId)
          : auth.pairing.deny(requestId);
        recordRateLimitSuccess(res);
        res.status(200).json({
          requestId: result.requestId,
          status: result.status,
          expiresAt: result.expiresAt,
        });
      } catch (error) {
        recordRateLimitFailure(res);
        return toHttpError(error);
      }
    }),
  );

  router.get('/auth/devices', (_req, res) => {
    const auth = requireAuth(deps);
    res.status(200).json({
      devices: auth.deviceTokens.list().map((item) => ({
        id: item.id,
        name: item.name,
        createdAt: item.createdAt,
        lastUsedAt: item.lastUsedAt,
        expiresAt: item.expiresAt,
      })),
    });
  });

  router.delete('/auth/devices/:id', (req, res) => {
    const auth = requireAuth(deps);
    const removed = auth.deviceTokens.revoke(req.params.id);
    if (!removed) {
      throw new HttpError(404, 'DEVICE_NOT_FOUND', '设备不存在');
    }
    res.status(200).json({ id: req.params.id, revoked: true });
  });

  router.get(
    '/auth/sessions',
    asyncHandler(async (req, res) => {
      if (!services) {
        throw new HttpError(503, 'AUTH_UNAVAILABLE', '会话服务未启用');
      }
      const principal = readPrincipal(res);
      if (!principal) {
        throw new HttpError(401, 'UNAUTHORIZED', '认证信息缺失或错误');
      }
      const currentId = resolveCurrentSession(services, req)?.id ?? '';
      const records = canManageSessions(principal.roles)
        ? services.sessions.listAll()
        : services.sessions.listByPrincipal(principal.id);
      res.status(200).json({
        sessions: records.map((record) =>
          toSessionSummary(record, currentId),
        ),
      });
    }),
  );

  router.delete(
    '/auth/sessions/:id',
    asyncHandler(async (req, res) => {
      if (!services) {
        throw new HttpError(503, 'AUTH_UNAVAILABLE', '会话服务未启用');
      }
      const principal = readPrincipal(res);
      if (!principal) {
        throw new HttpError(401, 'UNAUTHORIZED', '认证信息缺失或错误');
      }
      const record = findSession(services, readPathParam(req.params.id));
      if (!record) {
        throw new HttpError(404, 'SESSION_NOT_FOUND', '会话不存在');
      }
      if (
        record.principalId !== principal.id &&
        !canManageSessions(principal.roles)
      ) {
        throw new HttpError(403, 'PERMISSION_DENIED', '权限不足');
      }
      const currentRecord = resolveCurrentSession(services, req);
      services.sessions.revoke(record.id);
      audit(services, {
        action: 'session.revoke',
        outcome: 'success',
        principal: {
          id: principal.id,
          kind: principal.kind,
          username: principal.username,
          tenantId: principal.tenantId,
        },
        ip: req.ip ?? '',
        userAgent: req.header('user-agent') ?? '',
        target: record.id,
      });
      if (record.id === (currentRecord?.id ?? '')) {
        res.setHeader(
          'Set-Cookie',
          buildClearSessionCookie(services.config.cookie),
        );
      }
      res.status(200).json({ id: record.id, revoked: true });
    }),
  );

  return router;
};
