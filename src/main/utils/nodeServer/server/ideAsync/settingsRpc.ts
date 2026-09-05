import Store from 'electron-store';
import { StoreStorageKey } from '../../../../consts';
import type { LogicFuncProps } from '../../router';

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

/** IDE Async 设置持久化（独立终端/浏览器窗口与宿主共享同一份） */
export const settingsStore = new Store<Record<string, unknown>>({
  name: 'ide-async-settings',
});

/** /ide/settings/rpc 入口：IDE Async 应用设置读取/写入 */
export default async function (props: Props): Promise<IdeSettingsRpcResp> {
  const body = (props?.requestBody?.body ?? {}) as Record<string, unknown>;
  const action = typeof body.action === 'string' ? body.action : '';
  if (action === 'get') {
    const stored = settingsStore.get(StoreStorageKey.IdeAsyncSettingsStore) as
      | Record<string, unknown>
      | undefined;
    return { ok: true, settings: stored ?? null };
  }
  if (action === 'set') {
    if (!body.settings || typeof body.settings !== 'object') {
      return { ok: false, error: 'invalid-settings' };
    }
    settingsStore.set(StoreStorageKey.IdeAsyncSettingsStore, body.settings);
    return { ok: true };
  }
  return { ok: false, error: 'invalid-action' };
}
