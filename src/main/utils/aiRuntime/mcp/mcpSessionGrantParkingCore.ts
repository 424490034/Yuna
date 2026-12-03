// info MCP 会话工具授权停放纯核心
// info 关闭会话时保存 closeSession 返回的 grants；恢复会话打开视图后按 issuer/entry 精确重放

import type {
  McpOpenSessionInput,
  McpSessionToolViewStore,
  McpToolGrant,
} from './mcpSessionToolViewTypes';

// info 停放表接口
export interface McpSessionGrantParking {
  /** 保存会话授权 */
  park(sessionKey: string, grants: readonly McpToolGrant[]): void;
  /** 读取并移除会话授权 */
  take(sessionKey: string): McpToolGrant[] | undefined;
  /** 查看会话授权（不移除） */
  peek(sessionKey: string): readonly McpToolGrant[] | undefined;
  /** 清空全部停放授权 */
  clear(): void;
}

// info 创建停放表
export function createMcpSessionGrantParking(): McpSessionGrantParking {
  const parked = new Map<string, McpToolGrant[]>();
  return {
    park(sessionKey, grants) {
      if (grants.length === 0) {
        parked.delete(sessionKey);
        return;
      }
      parked.set(sessionKey, [...grants]);
    },
    take(sessionKey) {
      const grants = parked.get(sessionKey);
      parked.delete(sessionKey);
      return grants;
    },
    peek(sessionKey) {
      return parked.get(sessionKey);
    },
    clear() {
      parked.clear();
    },
  };
}

// info 进程级停放表
export const mcpSessionGrantParking = createMcpSessionGrantParking();

// info 关闭会话并停放授权（接线点：ideChatService.closeMcpToolViewSessionsForThread）
export function parkMcpSessionGrants(
  store: McpSessionToolViewStore,
  sessionKey: string,
  parking: McpSessionGrantParking = mcpSessionGrantParking,
): McpToolGrant[] {
  const grants = store.closeSession(sessionKey);
  parking.park(sessionKey, grants);
  return grants;
}

// info 打开会话并重放停放授权（接线点：ideChatService 会话视图 openSession 之后）
export function openAndRestoreMcpSessionGrants(
  store: McpSessionToolViewStore,
  input: McpOpenSessionInput,
  parking: McpSessionGrantParking = mcpSessionGrantParking,
): McpToolGrant[] {
  store.openSession(input);
  const grants = parking.take(input.sessionId);
  if (!grants || grants.length === 0) return [];
  return store.grantSession(input.sessionId, grants);
}

// info 仅重放授权（调用方已自行 openSession）
export function restoreMcpSessionGrants(
  store: McpSessionToolViewStore,
  sessionKey: string,
  parking: McpSessionGrantParking = mcpSessionGrantParking,
): McpToolGrant[] {
  const grants = parking.take(sessionKey);
  if (!grants || grants.length === 0) return [];
  return store.grantSession(sessionKey, grants);
}
