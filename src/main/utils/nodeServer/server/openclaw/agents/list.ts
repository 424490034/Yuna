import { listAgentsSnapshot } from '../../../../openclaw/utils/agent-config';

/** 获取所有 Agent 快照（本地配置读取，与 YuanX 一致） */
export default async function () {
  try {
    const snapshot = await listAgentsSnapshot();
    return { success: true, ...snapshot };
  } catch (error) {
    return { success: false, error: String(error) };
  }
}
