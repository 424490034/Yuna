// info 标签页生命周期场景：真实浏览器加载扩展后打开、读取并关闭标签页
import type { ScenarioDefinition } from '../types';
import { profileDir } from './helpers';

// info 标签页场景期望标题
const EXPECTED_TITLE = 'fixture';

// info 标签页场景期望正文片段
const EXPECTED_TEXT = 'download';

// info 标签页生命周期场景
export const tabLifecycleScenario: ScenarioDefinition = {
  id: 'tab-lifecycle',
  name: '标签页生命周期（打开/读取/关闭）',
  run: async (deps) => {
    const session = await deps.launcher.launch(
      profileDir(deps, 'tab-lifecycle'),
    );
    try {
      deps.extensionIds[deps.browser] = session.extensionId;
      if (
        !session.openTab ||
        !session.readActiveTab ||
        !session.closeActiveTab
      ) {
        throw new Error('当前浏览器不支持标签页生命周期接口');
      }
      const url = `${deps.fixtureBaseUrl}/tab-lifecycle`;
      await session.openTab(url);
      const snapshot = await session.readActiveTab();
      if (snapshot.url !== url) {
        throw new Error(`标签页地址不符：${snapshot.url}`);
      }
      if (snapshot.title !== EXPECTED_TITLE) {
        throw new Error(`标签页标题不符：${snapshot.title}`);
      }
      if (!snapshot.text.includes(EXPECTED_TEXT)) {
        throw new Error(`标签页正文缺少片段：${EXPECTED_TEXT}`);
      }
      await session.closeActiveTab();
      return [
        `tabUrl=${snapshot.url}`,
        `tabTitle=${snapshot.title}`,
        `tabTextBytes=${snapshot.text.length}`,
        'tabClosed=true',
        `extensionId=${session.extensionId}`,
      ];
    } finally {
      await session.close().catch(() => undefined);
    }
  },
};
