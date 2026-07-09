import { ipcMainHandle } from '../ipcMain';
import { IpcMainKey } from '../../consts';
import { getGatewayManager } from '../../utils/nodeServer/server/openclaw/instance';
import type {
  OpenClawSkillInstallPayload,
  OpenClawSkillUpdatePayload,
  OpenClawSkillIdPayload,
} from './types';

/** 初始化 OpenClaw Skills 相关 IPC 处理器 */
export function initOpenClawSkillsIpc() {
  /* 获取技能列表（通过 Gateway skills.status） */
  ipcMainHandle(IpcMainKey.OpenClawSkillsList, async () => {
    const manager = getGatewayManager();
    if (!manager.isConnected()) return [];
    try {
      return await manager.rpc('skills.status');
    } catch {
      return [];
    }
  });

  /* 安装技能（通过 Gateway skills.install） */
  ipcMainHandle(IpcMainKey.OpenClawSkillsInstall, async (_, payload: OpenClawSkillInstallPayload) => {
    const manager = getGatewayManager();
    if (!manager.isConnected()) return { success: false, error: 'Gateway 未连接' };
    try {
      const result = await manager.rpc('skills.install', payload);
      return { success: true, data: result };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });

  /* 卸载技能（通过 Gateway skills.update 禁用） */
  ipcMainHandle(IpcMainKey.OpenClawSkillsUninstall, async (_, { skillId }: OpenClawSkillIdPayload) => {
    const manager = getGatewayManager();
    if (!manager.isConnected()) return { success: false, error: 'Gateway 未连接' };
    try {
      const result = await manager.rpc('skills.update', { skillId, enabled: false });
      return { success: true, data: result };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });

  /* 更新技能配置（通过 Gateway skills.update） */
  ipcMainHandle(IpcMainKey.OpenClawSkillsUpdate, async (_, payload: OpenClawSkillUpdatePayload) => {
    const manager = getGatewayManager();
    if (!manager.isConnected()) return { success: false, error: 'Gateway 未连接' };
    try {
      const result = await manager.rpc('skills.update', payload);
      return { success: true, data: result };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });

  /* 获取技能配置（通过 Gateway skills.bins） */
  ipcMainHandle(IpcMainKey.OpenClawSkillsConfig, async (_, { skillId }: OpenClawSkillIdPayload) => {
    const manager = getGatewayManager();
    if (!manager.isConnected()) return null;
    try {
      return await manager.rpc('skills.bins', { skillId });
    } catch {
      return null;
    }
  });
}
