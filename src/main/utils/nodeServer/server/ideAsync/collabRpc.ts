/**
 * 协作会话 RPC（/ide/collab/rpc）：创建/加入/离开/换房/状态/轮询。
 * 渲染层只传窗口身份与会话标识，房间密钥与快照都留在主进程。
 */
import type { LogicFuncProps } from '../../router';
import { getCollabRegistry } from '../../../aiRuntime/ide/collab/collabRegistry';
import type {
  CollabGuestView,
  CollabRoomView,
} from '../../../aiRuntime/ide/collab/roomCore';
import type { CollabHostFrame } from '../../../aiRuntime/ide/collab/types';
import { normalizeRelayConfig, relayDisabledStatus } from '../../../aiRuntime/ide/collab/relayClientCore';
import type { CollabShareScope } from '../../../aiRuntime/ide/collab/types';
import { requireConnectionRole, type CollabConnection } from '../../../aiRuntime/ide/collab/connectionCore';

/** 协作 RPC 动作 */
export type IdeCollabAction =
  | 'create'
  | 'join'
  | 'leave'
  | 'stop'
  | 'switch'
  | 'status'
  | 'poll'
  | 'resync'
  | 'sweep'
  | 'update-scope'
  | 'write-token'
  | 'preload-key'
  | 'cancel-preload'
  | 'relay';

/** 协作 RPC 请求体 */
export interface IdeCollabRpcReq {
  /** 动作 */
  action?: IdeCollabAction;
  /** 服务端签发的连接令牌（除 create/join/relay 外必填） */
  connectionToken?: string;
  /** host 或 guest 标识（仅加入时作为 guest 身份，授权不依赖此字段） */
  actorId?: string;
  /** 会话标识 */
  sessionId?: string;
  /** 房间标识 */
  roomId?: string;
  /** guest 标识 */
  guestId?: string;
  /** 显示名 */
  displayName?: string;
  /** 房间口令 */
  passphrase?: string;
  /** 是否只读 */
  readOnly?: boolean;
  /** 共享范围 */
  scope?: CollabShareScope;
  /** 已收到最大序号 */
  afterSeq?: number;
  /** 客户端已确认的游标 */
  ackCursor?: number;
  /** relay 地址 */
  relayUrl?: string;
  /** relay 令牌 */
  relayToken?: string;
  /** 期望写令牌（仅内存持有，不落盘） */
  writeToken?: string;
}

/** relay 状态响应 */
export interface IdeCollabRelayView {
  /** 是否启用 */
  enabled: boolean;
  /** 当前状态 */
  status: string;
  /** 非敏感 origin */
  origin: string;
}

/** 协作 RPC 响应 */
export interface IdeCollabRpcResp {
  /** 是否成功 */
  ok: boolean;
  /** 房间视图 */
  room?: CollabRoomView;
  /** host 标识 */
  hostId?: string;
  /** guest 视图 */
  guest?: CollabGuestView;
  /** host 视角的 guest 列表 */
  guests?: CollabGuestView[];
  /** 初始/增量帧 */
  frames?: CollabHostFrame[];
  /** 服务端签发的连接令牌 */
  connectionToken?: string;
  /** 当前角色 */
  role?: 'host' | 'guest';
  /** 是否要求重同步 */
  resync?: boolean;
  /** 下一次确认游标 */
  nextCursor?: number;
  /** 自动重加入状态（relay guest） */
  rejoinState?: 'active' | 'exhausted';
  /** 当前窗口已用自动重加入次数（relay guest） */
  rejoinAttempts?: number;
  /** 当前窗口剩余自动重加入次数（relay guest） */
  rejoinRemaining?: number;
  /** relay 视图 */
  relay?: IdeCollabRelayView;
  /** guest 密钥预载状态（不携带密钥明文） */
  preload?: IdeCollabPreloadView;
  /** 错误码 */
  code?: string;
  /** 错误描述 */
  error?: string;
}

/** guest 密钥预载状态视图（不携带密钥明文） */
export interface IdeCollabPreloadView {
  /** 预载状态 */
  status: 'ready' | 'failed' | 'cancelled';
  /** 是否命中既有缓存 */
  cached?: boolean;
  /** 错误分类 */
  code?: string;
  /** 错误提示 */
  error?: string;
}

type Props = LogicFuncProps<IdeCollabRpcReq, IdeCollabRpcResp>;

/** 读取必填字符串字段 */
function readText(body: Record<string, unknown>, key: string): string {
  const value = body[key];
  return typeof value === 'string' ? value.trim() : '';
}

/** 读取可选布尔字段 */
function readBoolean(body: Record<string, unknown>, key: string): boolean | undefined {
  const value = body[key];
  return typeof value === 'boolean' ? value : undefined;
}

/** 读取可选范围字段 */
function readScope(body: Record<string, unknown>): CollabShareScope | undefined {
  const value = body.scope;
  return value === 'session' || value === 'room' ? value : undefined;
}

/** 读取可选数字字段 */
function readNumber(body: Record<string, unknown>, key: string): number {
  const value = body[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

/** 解析连接令牌并返回失败响应 */
function readConnection(
  registry: ReturnType<typeof getCollabRegistry>,
  body: Record<string, unknown>,
): { connection: CollabConnection } | { code: string; error: string } {
  const resolved = registry.resolveConnection(readText(body, 'connectionToken'));
  if (!resolved.ok) {
    return { code: resolved.code, error: resolved.message };
  }
  return { connection: resolved.value };
}

/** 协作 RPC 入口 */
export default async function ideCollabRpc(props: Props): Promise<IdeCollabRpcResp> {
  const body = (props?.requestBody?.body ?? {}) as Record<string, unknown>;
  const action = readText(body, 'action');
  const registry = getCollabRegistry();
  try {
    switch (action) {
      case 'create': {
        const sessionId = readText(body, 'sessionId');
        if (!sessionId) {
          return { ok: false, code: 'invalid-field', error: 'sessionId is required' };
        }
        const result = registry.createRoom({
          sessionId,
          ...(readText(body, 'passphrase') ? { passphrase: readText(body, 'passphrase') } : {}),
          ...(readBoolean(body, 'readOnly') !== undefined ? { readOnly: Boolean(readBoolean(body, 'readOnly')) } : {}),
          ...(readScope(body) ? { scope: readScope(body) } : {}),
          ...(readText(body, 'relayUrl') ? { relayUrl: readText(body, 'relayUrl') } : {}),
          ...(readText(body, 'relayToken') ? { relayToken: readText(body, 'relayToken') } : {}),
          ...(readText(body, 'writeToken') ? { writeToken: readText(body, 'writeToken') } : {}),
        });
        if (!result.ok) {
          return { ok: false, code: result.code, error: result.message };
        }
        return {
          ok: true,
          room: result.value.room,
          hostId: result.value.hostId,
          connectionToken: result.value.connectionToken,
          frames: result.value.frames,
        };
      }
      case 'join': {
        const roomId = readText(body, 'roomId');
        if (!roomId) {
          return { ok: false, code: 'invalid-field', error: 'roomId is required' };
        }
        const relayUrl = readText(body, 'relayUrl');
        const result = relayUrl
          ? registry.joinRelayRoom({
              roomId,
              guestId: readText(body, 'guestId') || readText(body, 'actorId'),
              ...(readText(body, 'displayName') ? { displayName: readText(body, 'displayName') } : {}),
              ...(readText(body, 'passphrase') ? { passphrase: readText(body, 'passphrase') } : {}),
              relayUrl,
              ...(readText(body, 'relayToken') ? { relayToken: readText(body, 'relayToken') } : {}),
            })
          : registry.joinRoom({
              roomId,
              ...(readText(body, 'guestId') ? { guestId: readText(body, 'guestId') } : {}),
              ...(readText(body, 'displayName') ? { displayName: readText(body, 'displayName') } : {}),
              ...(readText(body, 'passphrase') ? { passphrase: readText(body, 'passphrase') } : {}),
            });
        if (!result.ok) {
          return { ok: false, code: result.code, error: result.message };
        }
        return {
          ok: true,
          room: result.value.room,
          guest: result.value.guest,
          connectionToken: result.value.connectionToken,
          frames: result.value.frames,
        };
      }
      case 'leave': {
        const auth = readConnection(registry, body);
        if (!('connection' in auth)) {
          return { ok: false, code: auth.code, error: auth.error };
        }
        const result = registry.leave(auth.connection.roomId, auth.connection.principalId);
        return result.ok ? { ok: true } : { ok: false, code: result.code, error: result.message };
      }
      case 'stop': {
        const auth = readConnection(registry, body);
        if (!('connection' in auth)) {
          return { ok: false, code: auth.code, error: auth.error };
        }
        const role = requireConnectionRole(auth.connection, 'host');
        if (!role.ok) {
          return { ok: false, code: role.code, error: role.message };
        }
        const result = registry.stopShare(auth.connection.roomId, auth.connection.principalId);
        return result.ok ? { ok: true } : { ok: false, code: result.code, error: result.message };
      }
      case 'switch': {
        const auth = readConnection(registry, body);
        if (!('connection' in auth)) {
          return { ok: false, code: auth.code, error: auth.error };
        }
        const role = requireConnectionRole(auth.connection, 'host');
        if (!role.ok) {
          return { ok: false, code: role.code, error: role.message };
        }
        const sessionId = readText(body, 'sessionId');
        if (!sessionId) {
          return { ok: false, code: 'invalid-field', error: 'sessionId is required' };
        }
        const result = registry.switchRoom(auth.connection.roomId, auth.connection.principalId, { sessionId });
        if (!result.ok) {
          return { ok: false, code: result.code, error: result.message };
        }
        return {
          ok: true,
          room: result.value.room,
          hostId: result.value.hostId,
          connectionToken: result.value.connectionToken,
          frames: result.value.frames,
        };
      }
      case 'status': {
        const auth = readConnection(registry, body);
        if (!('connection' in auth)) {
          return { ok: false, code: auth.code, error: auth.error };
        }
        const result = registry.status(auth.connection.roomId, auth.connection.principalId);
        if (!result.ok) {
          return { ok: false, code: result.code, error: result.message };
        }
        return {
          ok: true,
          room: result.value.room,
          role: result.value.role,
          ...(result.value.guest ? { guest: result.value.guest } : {}),
          ...(result.value.guests ? { guests: result.value.guests } : {}),
          frames: result.value.frames,
          resync: result.value.resync,
          nextCursor: result.value.nextCursor,
          ...(result.value.rejoinState ? { rejoinState: result.value.rejoinState } : {}),
          ...(result.value.rejoinAttempts !== undefined ? { rejoinAttempts: result.value.rejoinAttempts } : {}),
          ...(result.value.rejoinRemaining !== undefined ? { rejoinRemaining: result.value.rejoinRemaining } : {}),
        };
      }
      case 'poll': {
        const auth = readConnection(registry, body);
        if (!('connection' in auth)) {
          return { ok: false, code: auth.code, error: auth.error };
        }
        const role = requireConnectionRole(auth.connection, 'guest');
        if (!role.ok) {
          return { ok: false, code: role.code, error: role.message };
        }
        const result = registry.pollGuest(
          auth.connection.roomId,
          auth.connection.principalId,
          readNumber(body, 'afterSeq'),
          { ackCursor: readNumber(body, 'ackCursor') },
        );
        if (!result.ok) {
          return { ok: false, code: result.code, error: result.message };
        }
        return {
          ok: true,
          room: result.value.room,
          role: result.value.role,
          ...(result.value.guest ? { guest: result.value.guest } : {}),
          frames: result.value.frames,
          resync: result.value.resync,
          nextCursor: result.value.nextCursor,
          ...(result.value.rejoinState ? { rejoinState: result.value.rejoinState } : {}),
          ...(result.value.rejoinAttempts !== undefined ? { rejoinAttempts: result.value.rejoinAttempts } : {}),
          ...(result.value.rejoinRemaining !== undefined ? { rejoinRemaining: result.value.rejoinRemaining } : {}),
        };
      }
      case 'resync': {
        const auth = readConnection(registry, body);
        if (!('connection' in auth)) {
          return { ok: false, code: auth.code, error: auth.error };
        }
        const role = requireConnectionRole(auth.connection, 'guest');
        if (!role.ok) {
          return { ok: false, code: role.code, error: role.message };
        }
        const result = registry.resyncGuest(auth.connection.roomId, auth.connection.principalId);
        if (!result.ok) {
          return { ok: false, code: result.code, error: result.message };
        }
        return {
          ok: true,
          room: result.value.room,
          role: result.value.role,
          ...(result.value.guest ? { guest: result.value.guest } : {}),
          frames: result.value.frames,
          resync: result.value.resync,
          nextCursor: result.value.nextCursor,
          ...(result.value.rejoinState ? { rejoinState: result.value.rejoinState } : {}),
          ...(result.value.rejoinAttempts !== undefined ? { rejoinAttempts: result.value.rejoinAttempts } : {}),
          ...(result.value.rejoinRemaining !== undefined ? { rejoinRemaining: result.value.rejoinRemaining } : {}),
        };
      }
      case 'sweep': {
        const auth = readConnection(registry, body);
        if (!('connection' in auth)) {
          return { ok: false, code: auth.code, error: auth.error };
        }
        registry.sweep();
        return { ok: true };
      }
      case 'update-scope': {
        const auth = readConnection(registry, body);
        if (!('connection' in auth)) {
          return { ok: false, code: auth.code, error: auth.error };
        }
        const role = requireConnectionRole(auth.connection, 'host');
        if (!role.ok) {
          return { ok: false, code: role.code, error: role.message };
        }
        const scope = readScope(body);
        if (!scope) {
          return { ok: false, code: 'invalid-field', error: 'scope is required' };
        }
        const result = registry.updateScope(auth.connection.roomId, auth.connection.principalId, scope);
        return result.ok ? { ok: true } : { ok: false, code: result.code, error: result.message };
      }
      case 'write-token': {
        const auth = readConnection(registry, body);
        if (!('connection' in auth)) {
          return { ok: false, code: auth.code, error: auth.error };
        }
        const role = requireConnectionRole(auth.connection, 'guest');
        if (!role.ok) {
          return { ok: false, code: role.code, error: role.message };
        }
        const writeToken = readText(body, 'writeToken');
        if (!writeToken) {
          return { ok: false, code: 'invalid-field', error: 'writeToken is required' };
        }
        const result = registry.submitWriteToken(
          auth.connection.roomId,
          auth.connection.principalId,
          writeToken,
        );
        return result.ok ? { ok: true } : { ok: false, code: result.code, error: result.message };
      }
      case 'preload-key': {
        const roomId = readText(body, 'roomId');
        if (!roomId) {
          return { ok: false, code: 'invalid-field', error: 'roomId is required' };
        }
        const result = await registry.preloadGuestKey({
          roomId,
          ...(readText(body, 'relayUrl') ? { relayUrl: readText(body, 'relayUrl') } : {}),
          ...(readText(body, 'relayToken') ? { relayToken: readText(body, 'relayToken') } : {}),
          ...(readText(body, 'passphrase') ? { passphrase: readText(body, 'passphrase') } : {}),
        });
        return result.ok
          ? { ok: true, preload: { status: 'ready', cached: result.cached } }
          : {
              ok: false,
              code: result.code,
              error: result.message,
              preload: { status: 'failed', code: result.code, error: result.message },
            };
      }
      case 'cancel-preload': {
        const roomId = readText(body, 'roomId');
        if (!roomId) {
          return { ok: false, code: 'invalid-field', error: 'roomId is required' };
        }
        registry.cancelGuestKeyPreload({
          roomId,
          ...(readText(body, 'relayUrl') ? { relayUrl: readText(body, 'relayUrl') } : {}),
          ...(readText(body, 'relayToken') ? { relayToken: readText(body, 'relayToken') } : {}),
          ...(readText(body, 'passphrase') ? { passphrase: readText(body, 'passphrase') } : {}),
        });
        return { ok: true, preload: { status: 'cancelled' } };
      }
      case 'relay': {
        const parsed = normalizeRelayConfig({
          url: readText(body, 'relayUrl'),
          token: readText(body, 'relayToken'),
        });
        if (!parsed.ok) {
          return { ok: false, code: parsed.code, error: parsed.message };
        }
        if (!parsed.value) {
          return { ok: true, relay: relayDisabledStatus() };
        }
        const parsedUrl = new URL(parsed.value.url);
        return {
          ok: true,
          relay: { enabled: true, status: 'disabled', origin: `${parsedUrl.protocol}//${parsedUrl.host}` },
        };
      }
      default:
        return { ok: false, code: 'invalid-field', error: `unknown action: ${action || '(empty)'}` };
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, code: 'invalid-field', error: message };
  }
}
