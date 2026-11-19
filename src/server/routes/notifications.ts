import { Router, type Request, type Response } from 'express';
import { HttpError } from '../core/errors';
import { normalizeNotificationQuery } from '../history/query';
import type {
  HistoryQueryService,
  NotificationListResult,
  NotificationQuery,
  NotificationRecord,
} from '../history/types';
import type { HeadlessAuthRuntime } from '../auth/runtime';
import type { Principal } from '../auth/principal';
import { canManageAll } from '../auth/roles';
import { asyncHandler } from '../middleware/asyncHandler';
import { readPrincipal } from '../middleware/auth';
import type { RouteDeps } from './deps';

/** 通知 SSE 轮询间隔 */
const SSE_POLL_MS = 1000;
/** 通知 SSE 心跳间隔 */
const SSE_HEARTBEAT_MS = 15000;
/** 单次推送通知上限 */
const SSE_BATCH_SIZE = 50;
/** 单次扫描上限 */
const MAX_SCAN = 2000;

/** 发送 SSE 帧 */
const sendEvent = (res: Response, event: string, data: unknown): void => {
  if (res.writableEnded) {
    return;
  }
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
};

/**
 * 读取布尔查询参数
 * @param value 原始值
 * @param fallback 默认值
 * @returns 布尔值
 */
const readFlag = (value: unknown, fallback = false): boolean => {
  if (value === undefined || value === null || value === '') {
    return fallback;
  }
  const normalized = String(value).trim().toLowerCase();
  return ['1', 'true', 'yes', 'on'].includes(normalized);
};

/**
 * 读取通知主键
 * @param value 原始值
 * @returns 主键
 */
const readNotificationId = (value: unknown): number => {
  const id = Number(value);
  if (!Number.isInteger(id) || id < 1) {
    throw new HttpError(
      400,
      'INVALID_NOTIFICATION_ID',
      '通知主键必须为正整数',
    );
  }
  return id;
};

/**
 * 校验通知存储可写
 * @param history 历史查询服务
 */
const assertNotificationWritable = async (
  history: HistoryQueryService,
): Promise<void> => {
  const status = await history.getStatus();
  if (status.degraded) {
    throw new HttpError(
      503,
      'NOTIFICATIONS_UNAVAILABLE',
      '通知存储不可用，已降级到只读历史',
    );
  }
};

/**
 * 构建增量通知查询
 * @param sinceId 起始主键
 * @returns 查询参数
 */
const buildSseQuery = (sinceId: number): NotificationQuery => ({
  offset: 0,
  limit: SSE_BATCH_SIZE,
  unreadOnly: false,
  silence: 'include',
  category: null,
  from: null,
  to: null,
  sinceId,
});

/**
 * 构建全量扫描查询
 * @param query 基础查询
 * @param includeSilent 是否包含静默
 * @param unreadOnly 是否仅未读
 * @param offset 偏移
 * @param limit 数量
 * @returns 查询参数
 */
const buildScanQuery = (
  query: NotificationQuery,
  includeSilent: boolean,
  unreadOnly: boolean,
  offset: number,
  limit: number,
): NotificationQuery => ({
  ...query,
  offset,
  limit,
  unreadOnly,
  silence: includeSilent ? 'include' : 'exclude',
  sinceId: null,
});

/**
 * 判断通知是否可被身份访问
 * @param services 认证运行时
 * @param principal 身份
 * @param record 通知
 * @returns 是否可访问
 */
const canAccessNotification = (
  services: HeadlessAuthRuntime,
  principal: Principal,
  record: NotificationRecord,
): boolean =>
  Boolean(record.gid) && services.ownership.canAccess(principal, record.gid);

/**
 * 收集身份可见的通知
 * @param history 历史服务
 * @param query 查询参数
 * @param services 认证运行时
 * @param principal 身份
 * @returns 过滤后的结果
 */
const collectVisibleNotifications = async (
  history: HistoryQueryService,
  query: NotificationQuery,
  services: HeadlessAuthRuntime,
  principal: Principal,
): Promise<NotificationListResult> => {
  const chunk = Math.max(1, Math.min(100, query.limit * 2));
  const visible: NotificationRecord[] = [];
  let cursor = 0;
  let total = 0;
  let degraded = false;
  while (cursor < MAX_SCAN) {
    const page = await history.listNotifications({
      ...query,
      offset: cursor,
      limit: chunk,
    });
    degraded = page.degraded;
    total = page.total;
    visible.push(
      ...page.notifications.filter((item) =>
        canAccessNotification(services, principal, item),
      ),
    );
    cursor += page.notifications.length;
    if (page.notifications.length < chunk || cursor >= total) {
      break;
    }
  }
  const sliced = visible.slice(
    query.offset,
    query.offset + query.limit,
  );
  return {
    notifications: sliced,
    total: visible.length,
    unread: visible.filter((item) => !item.isRead).length,
    offset: query.offset,
    limit: query.limit,
    degraded,
  };
};

/**
 * 统计身份可见未读数
 * @param history 历史服务
 * @param services 认证运行时
 * @param principal 身份
 * @param includeSilent 是否包含静默
 * @returns 未读数量
 */
const countVisibleUnread = async (
  history: HistoryQueryService,
  services: HeadlessAuthRuntime,
  principal: Principal,
  includeSilent: boolean,
): Promise<number> => {
  let cursor = 0;
  let count = 0;
  while (cursor < MAX_SCAN) {
    const page = await history.listNotifications(
      buildScanQuery(
        buildSseQuery(0),
        includeSilent,
        true,
        cursor,
        100,
      ),
    );
    count += page.notifications.filter((item) =>
      canAccessNotification(services, principal, item),
    ).length;
    cursor += page.notifications.length;
    if (page.notifications.length < 100 || cursor >= page.total) {
      break;
    }
  }
  return count;
};

/**
 * 查找身份可访问的通知
 * @param history 历史服务
 * @param services 认证运行时
 * @param principal 身份
 * @param id 通知主键
 * @returns 通知记录或 null
 */
const findAccessibleNotification = async (
  history: HistoryQueryService,
  services: HeadlessAuthRuntime,
  principal: Principal,
  id: number,
): Promise<NotificationRecord | null> => {
  let cursor = 0;
  while (cursor < MAX_SCAN) {
    const page = await history.listNotifications({
      ...buildSseQuery(0),
      offset: cursor,
      limit: 100,
    });
    const found = page.notifications.find((item) => item.id === id);
    if (found) {
      return canAccessNotification(services, principal, found) ? found : null;
    }
    cursor += page.notifications.length;
    if (page.notifications.length < 100 || cursor >= page.total) {
      break;
    }
  }
  return null;
};

/**
 * 收集身份可见的通知主键
 * @param history 历史服务
 * @param services 认证运行时
 * @param principal 身份
 * @param includeSilent 是否包含静默
 * @param unreadOnly 是否仅未读
 * @returns 主键列表
 */
const collectAccessibleIds = async (
  history: HistoryQueryService,
  services: HeadlessAuthRuntime,
  principal: Principal,
  includeSilent: boolean,
  unreadOnly: boolean,
): Promise<number[]> => {
  const ids: number[] = [];
  let cursor = 0;
  while (cursor < MAX_SCAN) {
    const page = await history.listNotifications(
      buildScanQuery(buildSseQuery(0), includeSilent, unreadOnly, cursor, 100),
    );
    for (const item of page.notifications) {
      if (canAccessNotification(services, principal, item)) {
        ids.push(item.id);
      }
    }
    cursor += page.notifications.length;
    if (page.notifications.length < 100 || cursor >= page.total) {
      break;
    }
  }
  return ids;
};

/**
 * 挂载通知 SSE 事件流
 * @param history 历史查询服务
 * @param services 认证运行时
 * @param req 请求
 * @param res 响应
 */
const attachNotificationEvents = async (
  history: HistoryQueryService,
  services: HeadlessAuthRuntime | undefined,
  req: Request,
  res: Response,
): Promise<void> => {
  const principal = readPrincipal(res);
  const restricted = Boolean(services && principal && !canManageAll(principal.roles));
  res.status(200);
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-store');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();
  res.write(': connected\n\n');

  const since = Number((req.query as Record<string, unknown>).since);
  let lastId = Number.isSafeInteger(since) && since > 0 ? since : 0;
  let lastUnread = -1;
  let running = false;

  if (lastId === 0) {
    const latest = await history.listNotifications({
      ...buildSseQuery(0),
      sinceId: null,
      limit: 1,
    });
    lastId = latest.notifications[0]?.id ?? 0;
  }

  /** 推送一轮通知 */
  const tick = async (): Promise<void> => {
    if (running || res.writableEnded) {
      return;
    }
    running = true;
    try {
      const status = await history.getStatus();
      if (status.degraded) {
        sendEvent(res, 'status', { degraded: true, error: status.error });
        return;
      }
      const result = await history.listNotifications(buildSseQuery(lastId));
      for (const notification of result.notifications) {
        lastId = Math.max(lastId, notification.id);
        if (
          !restricted ||
          !services ||
          !principal ||
          canAccessNotification(services, principal, notification)
        ) {
          sendEvent(res, 'notification', notification);
        }
      }
      const unread =
        restricted && services && principal
          ? await countVisibleUnread(history, services, principal, false)
          : await history.countUnread(false);
      if (unread !== lastUnread) {
        lastUnread = unread;
        sendEvent(res, 'unread', { unread });
      }
    } catch (error) {
      sendEvent(res, 'status', {
        degraded: true,
        error: error instanceof Error ? error.message : '通知事件读取失败',
      });
    } finally {
      running = false;
    }
  };

  await tick();
  const timer = setInterval(() => {
    void tick();
  }, SSE_POLL_MS);
  timer.unref?.();
  const heartbeat = setInterval(() => {
    if (!res.writableEnded) {
      res.write(': ping\n\n');
    }
  }, SSE_HEARTBEAT_MS);
  heartbeat.unref?.();
  const cleanup = (): void => {
    clearInterval(timer);
    clearInterval(heartbeat);
    if (!res.writableEnded) {
      res.end();
    }
  };
  req.on('close', cleanup);
  res.on('close', cleanup);
};

/**
 * 创建通知路由
 * @param deps 路由依赖
 * @param history 历史查询服务
 * @param services 认证运行时
 * @returns 路由实例
 */
export const createNotificationsRouter = (
  deps: RouteDeps,
  history: HistoryQueryService,
  services?: HeadlessAuthRuntime,
): Router => {
  const router = Router();

  router.get(
    '/notifications',
    asyncHandler(async (req, res) => {
      const query = normalizeNotificationQuery(
        req.query as Record<string, unknown>,
        deps.config.maxTaskQuery,
      );
      const principal = readPrincipal(res);
      if (!services || !principal || canManageAll(principal.roles)) {
        res.status(200).json(await history.listNotifications(query));
        return;
      }
      res
        .status(200)
        .json(
          await collectVisibleNotifications(
            history,
            query,
            services,
            principal,
          ),
        );
    }),
  );

  router.get(
    '/notifications/unread-count',
    asyncHandler(async (req, res) => {
      const includeSilent = readFlag(
        (req.query as Record<string, unknown>).includeSilent,
      );
      const principal = readPrincipal(res);
      if (!services || !principal || canManageAll(principal.roles)) {
        res.status(200).json({
          unread: await history.countUnread(includeSilent),
        });
        return;
      }
      res.status(200).json({
        unread: await countVisibleUnread(
          history,
          services,
          principal,
          includeSilent,
        ),
      });
    }),
  );

  router.get(
    '/notifications/events',
    asyncHandler(async (req, res) => {
      await attachNotificationEvents(history, services, req, res);
    }),
  );

  router.post(
    '/notifications/read-all',
    asyncHandler(async (req, res) => {
      await assertNotificationWritable(history);
      const includeSilent = readFlag(
        (req.query as Record<string, unknown>).includeSilent,
      );
      const principal = readPrincipal(res);
      if (!services || !principal || canManageAll(principal.roles)) {
        const updated = await history.markAllNotificationsRead(includeSilent);
        res.status(200).json({ updated });
        return;
      }
      const ids = await collectAccessibleIds(
        history,
        services,
        principal,
        includeSilent,
        true,
      );
      let updated = 0;
      for (const id of ids) {
        if (await history.markNotificationRead(id)) {
          updated += 1;
        }
      }
      res.status(200).json({ updated });
    }),
  );

  router.post(
    '/notifications/:id/read',
    asyncHandler(async (req, res) => {
      await assertNotificationWritable(history);
      const id = readNotificationId(req.params.id);
      const principal = readPrincipal(res);
      if (services && principal && !canManageAll(principal.roles)) {
        const found = await findAccessibleNotification(
          history,
          services,
          principal,
          id,
        );
        if (!found) {
          throw new HttpError(
            404,
            'NOTIFICATION_NOT_FOUND',
            `通知不存在：${id}`,
          );
        }
      }
      const changed = await history.markNotificationRead(id);
      if (!changed) {
        throw new HttpError(
          404,
          'NOTIFICATION_NOT_FOUND',
          `通知不存在：${id}`,
        );
      }
      res.status(200).json({ id, read: true });
    }),
  );

  router.delete(
    '/notifications/:id',
    asyncHandler(async (req, res) => {
      await assertNotificationWritable(history);
      const id = readNotificationId(req.params.id);
      const principal = readPrincipal(res);
      if (services && principal && !canManageAll(principal.roles)) {
        const found = await findAccessibleNotification(
          history,
          services,
          principal,
          id,
        );
        if (!found) {
          throw new HttpError(
            404,
            'NOTIFICATION_NOT_FOUND',
            `通知不存在：${id}`,
          );
        }
      }
      const changed = await history.removeNotification(id);
      if (!changed) {
        throw new HttpError(
          404,
          'NOTIFICATION_NOT_FOUND',
          `通知不存在：${id}`,
        );
      }
      res.status(200).json({ id, removed: true });
    }),
  );

  router.delete(
    '/notifications',
    asyncHandler(async (req, res) => {
      await assertNotificationWritable(history);
      const includeSilent = readFlag(
        (req.query as Record<string, unknown>).includeSilent,
      );
      const principal = readPrincipal(res);
      if (!services || !principal || canManageAll(principal.roles)) {
        const deleted = await history.clearNotifications(includeSilent);
        res.status(200).json({ deleted });
        return;
      }
      const ids = await collectAccessibleIds(
        history,
        services,
        principal,
        includeSilent,
        false,
      );
      let deleted = 0;
      for (const id of ids) {
        if (await history.removeNotification(id)) {
          deleted += 1;
        }
      }
      res.status(200).json({ deleted });
    }),
  );

  return router;
};
