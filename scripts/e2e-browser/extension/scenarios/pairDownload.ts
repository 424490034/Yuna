// info 场景一：弹窗配对成功后触发浏览器下载，校验 aria2 目标文件逐字节一致
import type { ScenarioDefinition } from '../types';
import { downloadOnce, pairViaPopup, poll, profileDir } from './helpers';

// info 配对并下载场景
export const pairDownloadScenario: ScenarioDefinition = {
  id: 'pair-download',
  name: '配对并下载（弹窗配对 + aria2 落盘校验）',
  run: async (deps) => {
    deps.log(`[${deps.browser}] 启动浏览器并加载扩展`);
    const session = await deps.launcher.launch(
      profileDir(deps, 'pair-download'),
    );
    try {
      deps.extensionIds[deps.browser] = session.extensionId;
      const paired = await pairViaPopup(deps, session);
      await session.openPopup();
      await poll(
        async () => {
          const body = await session.readBodyText();
          return body.includes('已连接') || body.includes('配对成功')
            ? true
            : null;
        },
        { timeoutMs: 15_000, label: '等待弹窗显示已连接状态' },
      );
      const evidence = [
        `clientId=${paired.clientId}`,
        `installationId=${paired.installationId}`,
      ];
      evidence.push(...(await downloadOnce(deps, session, 'pair')));
      const taskList = await poll(
        async () => {
          const response = await session.sendMessage<{
            ok?: boolean;
            tasks?: Array<{ id: string; name: string; status: string }>;
          }>({ type: 'tasks', action: 'list' });
          const task = response.tasks?.find((item) =>
            item.name.startsWith('pair-'),
          );
          return response.ok && task?.status === 'completed' ? task : null;
        },
        { timeoutMs: 30_000, label: '等待扩展读取本地任务列表' },
      );
      const removed = await session.sendMessage<{ ok?: boolean }>({
        type: 'tasks',
        action: 'remove',
        taskId: taskList.id,
      });
      if (!removed.ok) {
        throw new Error('扩展删除本地任务失败');
      }
      evidence.push(`task=${taskList.id}:${taskList.status}`);
      return evidence;
    } finally {
      await session.close().catch(() => undefined);
    }
  },
};
