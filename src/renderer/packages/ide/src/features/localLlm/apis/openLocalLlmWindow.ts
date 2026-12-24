/**
 * 打开本地 LLM 管理独立窗口的渲染层调用。
 *
 * 复用现有窗口打开路由，由主进程按窗口动作创建或聚焦目标窗口。
 */
import axios from 'axios';
import { getServePort } from '../../../config/setupAxios';

// 本地 LLM 管理页在 IDE 渲染入口中的路由标识
export const LOCAL_LLM_WINDOW_ROUTE = '/local-llm';

// 传给窗口打开路由的动作标识
export const LOCAL_LLM_WINDOW_OPEN_ACTION = 'openLocalLlm';

// 现有独立窗口打开路由
const YUNA_WINDOW_OPEN_ROUTE = '/yuna/window/open';

// 打开或聚焦本地 LLM 管理窗口
export async function openLocalLlmWindow(): Promise<void> {
  if (typeof window === 'undefined') {
    throw new Error('local_llm_window_unavailable');
  }
  // 当前窗口身份，用于主进程定位调用方
  const callerWinId = new URLSearchParams(window.location.search).get('yunaWinId');
  if (!callerWinId) {
    throw new Error('local_llm_window_unavailable');
  }
  // 请求主进程创建或聚焦独立窗口
  const response = await axios.post(
    `http://127.0.0.1:${getServePort()}/api${YUNA_WINDOW_OPEN_ROUTE}`,
    { action: LOCAL_LLM_WINDOW_OPEN_ACTION, yunaWinId: callerWinId },
    { timeout: 15000, adapter: 'fetch' },
  );
  // 只接受明确的成功结果
  const result = response.data as { ok?: unknown } | null;
  if (!result || result.ok !== true) {
    throw new Error('local_llm_window_unavailable');
  }
}
