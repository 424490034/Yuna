// info 共享广播层进度节流策略单测：通道识别、合并键、终态立即发送

import { IpcMainKey } from '../../../consts';
import { resolveBroadcastThrottle } from '../throttlePolicies';

describe('resolveBroadcastThrottle', () => {
  it('工作区导入进度按传输 id 合并，done 阶段立即收尾', () => {
    // info 复制阶段
    const copying = resolveBroadcastThrottle('yuna', 'yuna-shell:workspaceTransferProgress', [
      { id: 'transfer-1', phase: 'copy' },
    ]);
    expect(copying).toEqual({
      intervalMs: 150,
      key: 'workspace-transfer:transfer-1',
      immediate: false,
    });

    // info 完成阶段
    const done = resolveBroadcastThrottle('yuna', 'yuna-shell:workspaceTransferProgress', [
      { id: 'transfer-1', phase: 'done' },
    ]);
    expect(done?.immediate).toBe(true);
  });

  it('工作区导入进度缺少任务 id 时不节流', () => {
    expect(
      resolveBroadcastThrottle('yuna', 'yuna-shell:workspaceTransferProgress', [{ phase: 'copy' }]),
    ).toBeNull();
  });

  it('桌面扫描进度使用固定合并键', () => {
    expect(resolveBroadcastThrottle('global', IpcMainKey.DesktopLnkScanProgress, [{}])).toEqual({
      intervalMs: 150,
      key: 'desktop-lnk-scan',
    });
  });

  it('aria2 进度事件按事件类型合并，非进度事件立即发送', () => {
    // info 进度事件
    expect(
      resolveBroadcastThrottle('global', IpcMainKey.Aria2MonitorEvent, [{ type: 'task-updated' }]),
    ).toEqual({ intervalMs: 200, key: 'aria2-monitor:task-updated' });

    // info 终态/一次性事件不节流
    expect(
      resolveBroadcastThrottle('global', IpcMainKey.Aria2MonitorEvent, [{ type: 'engine-state' }]),
    ).toBeNull();
  });

  it('未注册通道与错误作用域返回 null', () => {
    expect(resolveBroadcastThrottle('yuna', 'unknown:channel', [{}])).toBeNull();
    expect(resolveBroadcastThrottle('global', 'yuna-shell:workspaceTransferProgress', [{}])).toBeNull();
  });
});
