// info 设置变更单次广播：一次 set 只发一条消息并携带完整变更域集合，避免按域多次 IPC
import {
  broadcastToYunaWindows,
  YUNA_SHELL_SETTINGS_CHANGED_CHANNEL,
} from '../../../routerWin/ide/yunaAppWindow';

/**
 * 广播一次设置变更（携带变更域集合），一次写操作只产生一次 IPC。
 * path 兼容既有按单域订阅的消费者：单域时精确给出该域；多域时置空，
 * 既有消费者把空路径视为「未知域，保守刷新」，避免多域整包保存漏刷模型等域。
 * domains 供新增消费者一次感知全部变更域；经 broadcastToYunaWindows 发往全部存活窗口。
 */
export function broadcastSettingsDomainsChanged(domains: readonly string[]): void {
  if (domains.length === 0) {
    return;
  }
  const path = domains.length === 1 ? domains[0] : '';
  broadcastToYunaWindows(YUNA_SHELL_SETTINGS_CHANGED_CHANNEL, {
    path,
    domains: [...domains],
  });
}
