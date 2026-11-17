// info 场景四：同一扩展两个 profile 分别配对并保持隔离，撤销其一不影响另一个
import type { ExtensionSession, ScenarioDefinition } from '../types';
import {
  downloadOnce,
  pairViaPopup,
  profileDir,
  revokeAndWait,
} from './helpers';

// info 双 profile 隔离场景
export const dualProfileScenario: ScenarioDefinition = {
  id: 'dual-profile',
  name: '双 profile 隔离：独立配对且撤销互不影响',
  run: async (deps) => {
    let sessionA: ExtensionSession | null = null;
    let sessionB: ExtensionSession | null = null;
    try {
      sessionA = await deps.launcher.launch(profileDir(deps, 'dual-a'));
      const extensionId = sessionA.extensionId;
      deps.extensionIds[deps.browser] = extensionId;
      sessionB = await deps.launcher.launch(profileDir(deps, 'dual-b'));
      const pairA = await pairViaPopup(deps, sessionA);
      const pairB = await pairViaPopup(deps, sessionB);
      if (pairA.installationId === pairB.installationId) {
        throw new Error('两个 profile 的安装标识相同');
      }
      const installations = new Set([
        pairA.installationId,
        pairB.installationId,
      ]);
      const list = await deps.client.clientsList();
      const connected = list.clients.filter(
        (item) => installations.has(item.installationId) && item.connected,
      );
      if (connected.length < 2) {
        throw new Error(`双 profile 实时连接数不足：${connected.length}`);
      }
      const a = await downloadOnce(deps, sessionA, 'dual-a');
      const b = await downloadOnce(deps, sessionB, 'dual-b');
      await revokeAndWait(deps, sessionA, pairA.clientId);
      const after = await deps.client.clientsList();
      if (after.clients.some((item) => item.id === pairA.clientId)) {
        throw new Error('撤销后仍存在对应客户端');
      }
      const bAfter = await downloadOnce(deps, sessionB, 'dual-b-after');
      return [
        `installationA=${pairA.installationId}`,
        `installationB=${pairB.installationId}`,
        `connected=${connected.length}`,
        ...a,
        ...b,
        ...bAfter,
      ];
    } finally {
      await Promise.all([
        sessionA?.close().catch(() => undefined),
        sessionB?.close().catch(() => undefined),
      ]);
    }
  },
};
