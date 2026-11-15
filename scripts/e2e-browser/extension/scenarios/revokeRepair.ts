// info 场景三：应用撤销扩展令牌后扩展清除凭证，再次配对后可继续下载
import type { ScenarioDefinition } from '../types';
import {
  downloadOnce,
  pairViaPopup,
  profileDir,
  readDownloadConfig,
  revokeAndWait,
} from './helpers';

// info 撤销再配对场景
export const revokeRepairScenario: ScenarioDefinition = {
  id: 'revoke-repair',
  name: '撤销授权后扩展清除令牌并可重新配对下载',
  run: async (deps) => {
    const session = await deps.launcher.launch(
      profileDir(deps, 'revoke-repair'),
    );
    try {
      deps.extensionIds[deps.browser] = session.extensionId;
      const first = await pairViaPopup(deps, session);
      const firstDownload = await downloadOnce(deps, session, 'revoke-first');
      await revokeAndWait(deps, session, first.clientId);
      await session.openPopup();
      const storage = await session.readStorage();
      const download = readDownloadConfig(storage);
      if (
        typeof download.token === 'string' &&
        download.token.length > 0
      ) {
        throw new Error('撤销后扩展仍保留令牌');
      }
      const second = await pairViaPopup(deps, session);
      const secondDownload = await downloadOnce(
        deps,
        session,
        'revoke-second',
      );
      return [
        `firstClientId=${first.clientId}`,
        `secondClientId=${second.clientId}`,
        ...firstDownload,
        ...secondDownload,
      ];
    } finally {
      await session.close().catch(() => undefined);
    }
  },
};
