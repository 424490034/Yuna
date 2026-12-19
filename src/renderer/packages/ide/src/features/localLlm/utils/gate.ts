/**
 * 模块门控的纯派生逻辑。
 */
import type { LocalLlmSnapshot } from '../../../../../../../shared/localLlm/contracts';

// 模块门控当前应该展示的状态
export type LocalLlmGateStatus = 'checking' | 'unconfigured' | 'ready' | 'unavailable';

// 根据主进程快照与首次装载状态派生门控状态
export function resolveLocalLlmGateStatus(
  snapshot: LocalLlmSnapshot | null,
  booting: boolean,
): LocalLlmGateStatus {
  if (booting && !snapshot) {
    return 'checking';
  }
  if (!snapshot) {
    return 'unavailable';
  }
  if (snapshot.managerState === 'validating' || snapshot.managerState === 'starting') {
    return 'checking';
  }
  if (snapshot.userMessage !== null) {
    return 'unavailable';
  }
  if (snapshot.managerState === 'ready') {
    return snapshot.configured ? 'ready' : 'unconfigured';
  }
  if (snapshot.managerState === 'unconfigured') {
    return 'unconfigured';
  }
  return 'unavailable';
}
