import Store from 'electron-store';
import { StoreStorageKey } from '../../../../consts';
import type { LogicFuncProps } from '../../router';
import { broadcastYunaThemeMode } from '../../../routerWin/ide/yunaAppWindow';

export type IdeSettingsRpcReq = {
  /** get=读取设置快照 / set=写入设置快照 */
  action?: 'get' | 'set';
  /** set 动作的设置快照（全量覆盖） */
  settings?: Record<string, unknown>;
};

export type IdeSettingsRpcResp = {
  ok: boolean;
  /** get 动作返回已持久化的设置快照（未保存过时为 null，由渲染层合并默认值） */
  settings?: Record<string, unknown> | null;
  error?: string;
};

type Props = LogicFuncProps<IdeSettingsRpcReq, IdeSettingsRpcResp>;

/** IDE Yuna 设置持久化（独立终端/浏览器窗口 宿主共享同一份） */
export const settingsStore = new Store<Record<string, unknown>>({
  name: 'ide-yuna-settings',
});

/** 浅合并写入（渲染层 settings:set 传部分补丁；历史语义为全量覆盖，这里兼容两者） */
const mergeSettings = (
  prev: Record<string, unknown> | undefined,
  patch: Record<string, unknown>,
): Record<string, unknown> => ({ ...(prev ?? {}), ...patch });

/** /ide/settings/rpc 入口：IDE Yuna 应用设置读取/写入 */
export default async function (props: Props): Promise<IdeSettingsRpcResp> {
  const body = (props?.requestBody?.body ?? {}) as Record<string, unknown>;
  const action = typeof body.action === 'string' ? body.action : '';
  if (action === 'get') {
    const stored = settingsStore.get(StoreStorageKey.IdeYunaSettingsStore) as
      | Record<string, unknown>
      | undefined;
    return { ok: true, settings: stored ?? null };
  }
  if (action === 'set') {
    if (!body.settings || typeof body.settings !== 'object') {
      return { ok: false, error: 'invalid-settings' };
    }
    // info 部分补丁浅合并写入（避免覆盖未携带的其他设置域）
    const next = mergeSettings(
      settingsStore.get(StoreStorageKey.IdeYunaSettingsStore) as
        | Record<string, unknown>
        | undefined,
      body.settings as Record<string, unknown>,
    );
    settingsStore.set(StoreStorageKey.IdeYunaSettingsStore, next);
    // info 主题模式变更广播（多窗口主题跟随；与 Yuna settings:set 广播语义一致）
    const colorMode = (body.settings as { ui?: { colorMode?: unknown } }).ui?.colorMode;
    if (colorMode === 'light' || colorMode === 'dark' || colorMode === 'system') {
      broadcastYunaThemeMode(colorMode);
    }
    return { ok: true };
  }
  return { ok: false, error: 'invalid-action' };
}
