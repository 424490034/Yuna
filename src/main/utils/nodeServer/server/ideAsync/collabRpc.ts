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
  | 'relay';

/** 协作 RPC 请求体 */
export interface IdeCollabRpcReq {
  /** 动作 */
  action?: IdeCollabAction;
  /** host 或 guest 标识 */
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
  /** relay 地址 */
  relayUrl?: string;
  /** relay 令牌 */
  relayToken?: string;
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
  /** 当前角色 */
  role?: 'host' | 'guest';
  /** 是否要求重同步 */
  resync?: boolean;
  /** relay 视图 */
  relay?: IdeCollabRelayView;
  /** 错误码 */
  code?: string;
  /** 错误描述 */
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
          ...(readText(body, 'actorId') ? { hostId: readText(body, 'actorId') } : {}),
          sessionId,
          ...(readText(body, 'passphrase') ? { passphrase: readText(body, 'passphrase') } : {}),
          ...(readBoolean(body, 'readOnly') !== undefined ? { readOnly: Boolean(readBoolean(body, 'readOnly')) } : {}),
          ...(readScope(body) ? { scope: readScope(body) } : {}),
          ...(readText(body, 'relayUrl') ? { relayUrl: readText(body, 'relayUrl') } : {}),
          ...(readText(body, 'relayToken') ? { relayToken: readText(body, 'relayToken') } : {}),
        });
        if (!result.ok) {
          return { ok: false, code: result.code, error: result.message };
        }
        return { ok: true, room: result.value.room, hostId: result.value.hostId, frames: result.value.frames };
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
        return { ok: true, room: result.value.room, guest: result.value.guest, frames: result.value.frames };
      }
      case 'leave': {
        const actorId = readText(body, 'actorId') || readText(body, 'guestId');
        const result = registry.leave(actorId);
        return result.ok ? { ok: true } : { ok: false, code: result.code, error: result.message };
      }
      case 'stop': {
        const actorId = readText(body, 'actorId');
        const result = registry.stopShare(actorId);
        return result.ok ? { ok: true } : { ok: false, code: result.code, error: result.message };
      }
      case 'switch': {
        const actorId = readText(body, 'actorId');
        const sessionId = readText(body, 'sessionId');
        if (!actorId || !sessionId) {
          return { ok: false, code: 'invalid-field', error: 'actorId and sessionId are required' };
        }
        const result = registry.switchRoom(actorId, { sessionId });
        if (!result.ok) {
          return { ok: false, code: result.code, error: result.message };
        }
        return { ok: true, room: result.value.room, hostId: result.value.hostId, frames: result.value.frames };
      }
      case 'status': {
        const actorId = readText(body, 'actorId') || readText(body, 'guestId');
        const result = registry.status(actorId);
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
        };
      }
      case 'poll': {
        const guestId = readText(body, 'guestId');
        const afterSeq = typeof body.afterSeq === 'number' && Number.isFinite(body.afterSeq) ? body.afterSeq : 0;
        const result = registry.pollGuest(guestId, afterSeq);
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
        };
      }
      case 'resync': {
        const guestId = readText(body, 'guestId') || readText(body, 'actorId');
        const result = registry.resyncGuest(guestId);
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
        };
      }
      case 'sweep': {
        registry.sweep();
        return { ok: true };
      }
      case 'update-scope': {
        const actorId = readText(body, 'actorId');
        const scope = readScope(body);
        if (!scope) {
          return { ok: false, code: 'invalid-field', error: 'scope is required' };
        }
        const result = registry.updateScope(actorId, scope);
        return result.ok ? { ok: true } : { ok: false, code: result.code, error: result.message };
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
