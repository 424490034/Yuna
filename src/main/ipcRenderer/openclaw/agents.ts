import { ipcMainHandle } from '../ipcMain';
import { IpcMainKey } from '../../consts';
import { getGatewayManager } from '../../utils/nodeServer/server/openclaw/instance';
import type {
  OpenClawAgentCreatePayload,
  OpenClawAgentEditPayload,
  OpenClawAgentIdPayload,
} from './types';

/** 初始化 OpenClaw Agents 相关 IPC 处理器 */
export function initOpenClawAgentsIpc() {
  /* 获取 Agent 列表 */
  ipcMainHandle(IpcMainKey.OpenClawAgentsList, async () => {
    const manager = getGatewayManager();
    if (!manager.isConnected()) return [];
    return manager.rpc('agents.list');
  });

  /* 获取 Agent 详情（通过 agents.list 筛选） */
  ipcMainHandle(IpcMainKey.OpenClawAgentsDetail, async (_, { agentId }: OpenClawAgentIdPayload) => {
    const manager = getGatewayManager();
    if (!manager.isConnected()) return null;
    try {
      const result = await manager.rpc('agents.list');
      const agents = Array.isArray(result) ? result : [];
      return agents.find((agent: Record<string, unknown>) => agent.id === agentId) || null;
    } catch {
      return null;
    }
  });

  /* 创建 Agent */
  ipcMainHandle(IpcMainKey.OpenClawAgentsCreate, async (_, payload: OpenClawAgentCreatePayload) => {
    const manager = getGatewayManager();
    return manager.rpc('agents.create', payload);
  });

  /* 编辑 Agent */
  ipcMainHandle(IpcMainKey.OpenClawAgentsEdit, async (_, payload: OpenClawAgentEditPayload) => {
    const manager = getGatewayManager();
    return manager.rpc('agents.update', payload);
  });

  /* 删除 Agent */
  ipcMainHandle(IpcMainKey.OpenClawAgentsDel, async (_, { agentId }: OpenClawAgentIdPayload) => {
    const manager = getGatewayManager();
    return manager.rpc('agents.delete', { agentId });
  });
}
