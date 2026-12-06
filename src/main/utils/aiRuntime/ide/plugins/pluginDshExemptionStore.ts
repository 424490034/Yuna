/**
 * pluginDshExemptionStore — dsh 版本豁免存储（官方 compatibility.json / set_version_exemption 语义）。
 *
 * 官方语义：豁免按 `pkg@version → 宿主 dsh 版线` 记录（acceptRisk），仅豁免
 * engines.dsh 兼容性判定；peerDependencies 不可解析不在豁免范围。豁免随插件
 * 卸载显式撤销，重装同版本需重新确认。
 */
import Store from 'electron-store';
import { StoreStorageKey } from '../../../../consts';

/** 单条豁免记录（官方 compatibility.json 同构） */
export interface DshVersionExemptionRecord {
  /** 插件 npm 包名 */
  pkg: string;
  /** 插件版本（精确） */
  version: string;
  /** 接受风险时的宿主 dsh 版本线 */
  hostLine: string;
  /** 接受时间（ISO 8601） */
  acceptedAt: string;
}

/** 豁免存储（独立 electron-store 文件；键 = `pkg@version`） */
const exemptionStore = new Store<Record<string, unknown>>({
  name: 'ide-yuna-dsh-exemptions',
});

/** 豁免键（`pkg@version`，pkg 大小写不敏感） */
function exemptionKey(pkg: string, version: string): string {
  return `${pkg.trim().toLowerCase()}@${version.trim()}`;
}

/** 读取全部豁免记录 */
function loadAll(): Record<string, DshVersionExemptionRecord> {
  const raw = exemptionStore.get(StoreStorageKey.IdeYunaDshExemptions) as
    | Record<string, DshVersionExemptionRecord>
    | undefined;
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    return raw;
  }
  return {};
}

/** 持久化豁免记录 */
function saveAll(data: Record<string, DshVersionExemptionRecord>): void {
  exemptionStore.set(StoreStorageKey.IdeYunaDshExemptions, data as unknown as Record<string, unknown>);
}

/** 登记豁免（安装闸门 engines.dsh 判定放行） */
export function setDshVersionExemption(pkg: string, version: string, hostLine: string): void {
  const data = loadAll();
  data[exemptionKey(pkg, version)] = {
    pkg: pkg.trim(),
    version: version.trim(),
    hostLine,
    acceptedAt: new Date().toISOString(),
  };
  saveAll(data);
}

/** 撤销单条豁免 */
export function removeDshVersionExemption(pkg: string, version: string): void {
  const data = loadAll();
  delete data[exemptionKey(pkg, version)];
  saveAll(data);
}

/** 撤销某插件包的全部豁免（卸载面显式撤销） */
export function removeDshVersionExemptionsByPackage(pkg: string): void {
  const data = loadAll();
  const prefix = `${pkg.trim().toLowerCase()}@`;
  for (const key of Object.keys(data)) {
    if (key.startsWith(prefix)) {
      delete data[key];
    }
  }
  saveAll(data);
}

/** 读取单条豁免 */
export function readDshVersionExemption(pkg: string, version: string): DshVersionExemptionRecord | null {
  return loadAll()[exemptionKey(pkg, version)] ?? null;
}

/** 读取全部豁免记录（模型 list_version_exemptions 数据源） */
export function listDshVersionExemptions(): Record<string, DshVersionExemptionRecord> {
  return loadAll();
}

/** 当前豁免键集合（安装闸门放行判定用；键 = `pkg@version` 全小写） */
export function currentDshVersionExemptionKeys(): Set<string> {
  return new Set(Object.keys(loadAll()));
}
