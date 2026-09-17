import Store from 'electron-store';
import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import { StoreStorageKey } from '../../../../consts';
import type { LogicFuncProps } from '../../router';
import { broadcastYunaUiSettings } from '../../../routerWin/ide/yunaAppWindow';
import { runYunaProviderMigrationOnce } from '../../../aiRuntime/ide/chat/yunaProviderMigration';
import { stripLeakedMockModels } from './settingsSnapshotSanitize';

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

/**
 * 从磁盘直读设置快照（绕过 electron-store 实例内存缓存）。
 *
 * 背景：主进程产物按 chunk 切分后，settingsStore 可能被打包进多个 chunk 形成
 * 独立实例（各有内存缓存），写入方与读取方跨 chunk 时互不可见。
 * 读取顺序：store.path 落盘文件 → userData 目录约定路径 → 内存实例兜底。
 * 磁盘不可读时回退内存实例值，保证功能永不劣化。
 */
export function readIdeSettingsFromDisk(): Record<string, unknown> | undefined {
  // info 候选落盘路径：优先实例自身 path，缺失时按 electron-store 约定拼 userData 路径
  const candidates: string[] = [];
  const storePath = (settingsStore as unknown as { path?: string }).path;
  if (typeof storePath === 'string' && storePath) {
    candidates.push(storePath);
  }
  try {
    candidates.push(path.join(app.getPath('userData'), 'ide-yuna-settings.json'));
  } catch {
    // info app 未就绪（如 jest 环境）时忽略该候选
  }
  for (const file of candidates) {
    try {
      if (!fs.existsSync(file)) {
        continue;
      }
      const parsed = JSON.parse(fs.readFileSync(file, 'utf-8')) as Record<string, unknown>;
      const stored = parsed?.[StoreStorageKey.IdeYunaSettingsStore];
      if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
        return stored as Record<string, unknown>;
      }
    } catch {
      // info 单个候选解析失败继续尝试下一个，最终回退内存实例
    }
  }
  // info 兜底：内存实例（跨 chunk 隔离问题不存在时与磁盘等价）
  return settingsStore.get(StoreStorageKey.IdeYunaSettingsStore) as
    | Record<string, unknown>
    | undefined;
}

/**
 * 二级合并写入：
 * - 对象域（ui/agent/models/…）逐子键合并，未携带的子键保留旧值，
 *   避免渲染层单键补丁（如 {ui:{colorMode}}）覆盖其他外观设置；
 * - 标量与数组直接替换（数组整体语义，不做逐项合并）。
 */
const mergeSettings = (
  prev: Record<string, unknown> | undefined,
  patch: Record<string, unknown>,
): Record<string, unknown> => {
  const base = prev ?? {};
  const next: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    const oldValue = base[key];
    if (
      value !== null &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      oldValue !== null &&
      typeof oldValue === 'object' &&
      !Array.isArray(oldValue)
    ) {
      next[key] = { ...(oldValue as Record<string, unknown>), ...(value as Record<string, unknown>) };
    } else {
      next[key] = value;
    }
  }
  return next;
};

/** /ide/settings/rpc 入口：IDE Yuna 应用设置读取/写入 */
export default async function (props: Props): Promise<IdeSettingsRpcResp> {
  const body = (props?.requestBody?.body ?? {}) as Record<string, unknown>;
  const action = typeof body.action === 'string' ? body.action : '';
  if (action === 'get') {
    // info 触发存量本地模型配置迁移（幂等，fire-and-forget；本次返回迁移前快照）
    void runYunaProviderMigrationOnce();
    const stored = settingsStore.get(StoreStorageKey.IdeYunaSettingsStore) as
      | Record<string, unknown>
      | undefined;
    // info 剥离历史 mock 泄漏条目（幂等；发生剥离时回写，保证本次返回已干净）
    const stripped = stripLeakedMockModels(stored);
    if (stripped.changed) {
      settingsStore.set(StoreStorageKey.IdeYunaSettingsStore, stripped.next);
    }
    return { ok: true, settings: stripped.next ?? null };
  }
  if (action === 'set') {
    if (!body.settings || typeof body.settings !== 'object') {
      return { ok: false, error: 'invalid-settings' };
    }
    // info 部分补丁浅合并写入（避免覆盖未携带的其他设置域）
    const merged = mergeSettings(
      settingsStore.get(StoreStorageKey.IdeYunaSettingsStore) as
        | Record<string, unknown>
        | undefined,
      body.settings as Record<string, unknown>,
    );
    // info 写入前剥离 mock 泄漏条目（防陈旧渲染层状态回灌造成二次污染）
    const { next } = stripLeakedMockModels(merged);
    settingsStore.set(StoreStorageKey.IdeYunaSettingsStore, next);
    // info 写入包含 models 域时触发存量迁移（幂等，fire-and-forget）
    if ((body.settings as { models?: unknown }).models) {
      void runYunaProviderMigrationOnce();
    }
    // info ui 外观域变更广播（多窗口主题/配色/字体跟随；载荷携带完整 ui 补丁）
    const ui = (body.settings as { ui?: unknown }).ui;
    if (ui && typeof ui === 'object') {
      broadcastYunaUiSettings(ui as Record<string, unknown>);
    }
    return { ok: true };
  }
  return { ok: false, error: 'invalid-action' };
}
