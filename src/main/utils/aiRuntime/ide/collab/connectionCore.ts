/**
 * 协作连接身份：服务端签发随机令牌并记录房间、角色与参与者。
 * 授权只依据该记录，忽略客户端自报的 hostId/role。
 */
import { randomBytes } from 'node:crypto';
import { collabFail, collabOk, type CollabResult, type CollabRole } from './types';

/** 服务端连接记录（令牌不对外展示） */
export interface CollabConnection {
  /** 服务端签发令牌 */
  token: string;
  /** 绑定的房间标识 */
  roomId: string;
  /** 连接角色 */
  role: CollabRole;
  /** 参与者标识（hostId 或 guestId） */
  principalId: string;
}

/** 校验连接角色 */
export function requireConnectionRole(
  connection: CollabConnection,
  role: CollabRole,
): CollabResult<true> {
  if (connection.role !== role) {
    return collabFail('forbidden', `当前连接不是 ${role} 角色`);
  }
  return collabOk(true);
}

/** 连接令牌仓库 */
export class CollabConnectionStore {
  /** 令牌到连接记录的映射 */
  private readonly records = new Map<string, CollabConnection>();

  /** 签发新令牌并覆盖同房间同参与者的旧令牌 */
  issue(roomId: string, role: CollabRole, principalId: string): string {
    this.revokePrincipal(roomId, principalId);
    const token = randomBytes(32).toString('base64url');
    this.records.set(token, { token, roomId, role, principalId });
    return token;
  }

  /** 解析令牌；未知令牌返回 undefined */
  resolve(token: string): CollabConnection | undefined {
    if (!token) {
      return undefined;
    }
    return this.records.get(token);
  }

  /** 吊销单个令牌 */
  revoke(token: string): void {
    this.records.delete(token);
  }

  /** 吊销指定房间的全部令牌 */
  revokeRoom(roomId: string): void {
    for (const [token, record] of this.records) {
      if (record.roomId === roomId) {
        this.records.delete(token);
      }
    }
  }

  /** 吊销指定房间内某个参与者的全部令牌 */
  revokePrincipal(roomId: string, principalId: string): void {
    for (const [token, record] of this.records) {
      if (record.roomId === roomId && record.principalId === principalId) {
        this.records.delete(token);
      }
    }
  }

  /** 清空全部令牌（进程退出/测试） */
  clear(): void {
    this.records.clear();
  }

  /** 当前令牌数量（观测用） */
  get size(): number {
    return this.records.size;
  }
}
