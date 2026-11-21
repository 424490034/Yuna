/**
 * 启动域 PTY 会话动作 — 启动、列举、写入与尺寸调整。
 */

import {
  PTY_MAX_DIMENSION,
  PTY_MIN_COLS,
  PTY_MIN_ROWS,
  assertPtyEnabled,
  mapPtyFailure,
  readOptionalPtySessionId,
  readPtyData,
  readPtyDimension,
  readPtyOwner,
  readPtyProvider,
  readPtyStartCwd,
  readRequiredPtyDimension,
  readRequiredPtySessionId,
} from './launchPtyInput';
import {
  DEFAULT_PTY_PROVIDER_IDS,
  readPtyDefaults,
  requirePtySession,
  type LaunchPtyDependencies,
} from './launchPtyActionSupport';
import {
  Phase7RuntimeDomainError,
  type Phase7DomainAction,
  type Phase7DomainContext,
} from './types';

/** 创建启动动作 */
function createStartAction(deps: LaunchPtyDependencies): Phase7DomainAction {
  return (context: Phase7DomainContext): Record<string, unknown> => {
    assertPtyEnabled(context.payload);
    /** 生效默认值 */
    const defaults = readPtyDefaults(deps, DEFAULT_PTY_PROVIDER_IDS);
    /** 归属标识 */
    const owner = readPtyOwner(context.payload, defaults.owner);
    /** 工作目录 */
    const cwd = readPtyStartCwd(context.payload);
    /** 提供方标识 */
    const providerId = readPtyProvider(context.payload, defaults.allowedProviders);
    /** 可选会话标识 */
    const sessionId = readOptionalPtySessionId(context.payload);
    /** 列数 */
    const cols = readPtyDimension({
      payload: context.payload,
      key: 'cols',
      min: PTY_MIN_COLS,
      max: PTY_MAX_DIMENSION,
    });
    /** 行数 */
    const rows = readPtyDimension({
      payload: context.payload,
      key: 'rows',
      min: PTY_MIN_ROWS,
      max: PTY_MAX_DIMENSION,
    });
    /** PTY 宿主服务 */
    const service = deps.getService();
    if (service.list().length >= defaults.maxSessions) {
      throw new Phase7RuntimeDomainError(
        'denied',
        `active pty sessions reached the limit: ${defaults.maxSessions}`,
      );
    }
    /** 启动结果 */
    const result = service.start({
      ...(sessionId === undefined ? {} : { sessionId }),
      ...(providerId === undefined ? {} : { providerId }),
      ...(cols === undefined ? {} : { cols }),
      ...(rows === undefined ? {} : { rows }),
      cwd,
      ownerId: owner,
    });
    if (!result.ok) {
      throw mapPtyFailure(result);
    }
    return { domain: 'launch', action: 'ptyStart', session: result.session };
  };
}

/** 创建列举动作 */
function createListAction(deps: LaunchPtyDependencies): Phase7DomainAction {
  return (context: Phase7DomainContext): Record<string, unknown> => {
    assertPtyEnabled(context.payload);
    /** 归属标识 */
    const owner = readPtyOwner(
      context.payload,
      readPtyDefaults(deps, DEFAULT_PTY_PROVIDER_IDS).owner,
    );
    /** 当前归属的活跃会话 */
    const sessions = deps
      .getService()
      .list()
      .filter((session) => session.ownerId === owner);
    return {
      domain: 'launch',
      action: 'ptyList',
      owner,
      activeCount: sessions.length,
      sessions,
    };
  };
}

/** 创建写入动作 */
function createWriteAction(deps: LaunchPtyDependencies): Phase7DomainAction {
  return (context: Phase7DomainContext): Record<string, unknown> => {
    assertPtyEnabled(context.payload);
    /** PTY 宿主服务 */
    const service = deps.getService();
    /** 归属标识 */
    const owner = readPtyOwner(
      context.payload,
      readPtyDefaults(deps, DEFAULT_PTY_PROVIDER_IDS).owner,
    );
    /** 会话标识 */
    const sessionId = readRequiredPtySessionId(context.payload);
    /** 写入数据 */
    const data = readPtyData(context.payload);
    requirePtySession({ service, sessionId, owner });
    if (!service.write(sessionId, data)) {
      throw new Phase7RuntimeDomainError(
        'invalid-payload',
        `pty session is not running: ${sessionId}`,
      );
    }
    return {
      domain: 'launch',
      action: 'ptyWrite',
      sessionId,
      writtenBytes: Buffer.byteLength(data, 'utf8'),
    };
  };
}

/** 创建尺寸动作 */
function createResizeAction(deps: LaunchPtyDependencies): Phase7DomainAction {
  return (context: Phase7DomainContext): Record<string, unknown> => {
    assertPtyEnabled(context.payload);
    /** PTY 宿主服务 */
    const service = deps.getService();
    /** 归属标识 */
    const owner = readPtyOwner(
      context.payload,
      readPtyDefaults(deps, DEFAULT_PTY_PROVIDER_IDS).owner,
    );
    /** 会话标识 */
    const sessionId = readRequiredPtySessionId(context.payload);
    /** 列数 */
    const cols = readRequiredPtyDimension({
      payload: context.payload,
      key: 'cols',
      min: PTY_MIN_COLS,
      max: PTY_MAX_DIMENSION,
    });
    /** 行数 */
    const rows = readRequiredPtyDimension({
      payload: context.payload,
      key: 'rows',
      min: PTY_MIN_ROWS,
      max: PTY_MAX_DIMENSION,
    });
    requirePtySession({ service, sessionId, owner });
    if (!service.resize(sessionId, cols, rows)) {
      throw new Phase7RuntimeDomainError(
        'invalid-payload',
        `pty session is not running: ${sessionId}`,
      );
    }
    return {
      domain: 'launch',
      action: 'ptyResize',
      session: requirePtySession({ service, sessionId, owner }),
    };
  };
}

/** 创建会话动作表 */
export function createPtySessionActions(
  deps: LaunchPtyDependencies,
): Record<string, Phase7DomainAction> {
  return {
    ptyStart: createStartAction(deps),
    ptyList: createListAction(deps),
    ptyWrite: createWriteAction(deps),
    ptyResize: createResizeAction(deps),
  };
}

