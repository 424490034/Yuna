// info 场景二：关闭并重启浏览器后复用持久化令牌重连，并再次完成下载
import type { ScenarioDefinition } from '../types';
import {
  downloadOnce,
  pairViaPopup,
  profileDir,
  waitForConnectedClient,
} from './helpers';

// info 重启重连场景
export const restartReconnectScenario: ScenarioDefinition = {
  id: 'restart-reconnect',
  name: '浏览器重启后令牌重连并可再次下载',
  run: async (deps) => {
    const profile = profileDir(deps, 'restart-reconnect');
    let session = await deps.launcher.launch(profile);
    let installationId = '';
    try {
      deps.extensionIds[deps.browser] = session.extensionId;
      const paired = await pairViaPopup(deps, session);
      installationId = paired.installationId;
      const first = await downloadOnce(deps, session, 'restart-first');
      await session.close();
      deps.log(`[${deps.browser}] 浏览器已关闭，开始重启`);
      session = await deps.launcher.launch(profile);
      await session.openPopup();
      const connected = await waitForConnectedClient(deps, installationId);
      const second = await downloadOnce(deps, session, 'restart-second');
      return [`clientId=${connected.id}`, ...first, ...second];
    } finally {
      await session.close().catch(() => undefined);
    }
  },
};
