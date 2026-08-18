import { DesktopLnk } from '.';
import { StoreStorageKey } from '../../../../consts';
import {
  getScanSignature,
  listLnkEntries,
  resolveScanSources,
} from '../../../desktopLnkScan';
import { downloadDesktopLnkIcon } from '../../../desktopLnk';
import { scanProgress } from '../../utils/desktopLnkScanProgress';
import { scanCache, buildLnkDiff, mergeScanResult } from './scanCache';
import { DesktopTrayLnkModel, LnkFiles, ScanEntry } from '../../types/desktopLnk';
import { ListModel } from '../listModel';

class DesktopTrayLnkClass extends ListModel {
  modelKey = StoreStorageKey.WindowDesktopTrayLnkStore;
  private initPromise: Promise<void> | null = null;

  async init() {
    if (this.initPromise) {
      return this.initPromise;
    }

    this.initPromise = (async () => {
      try {
        // 1. 解析 4 来源并异步列取 .lnk 条目
        scanProgress.report({
          status: 'running',
          phase: 'scan',
          done: 0,
          total: 0,
          currentName: '正在扫描应用',
        });
        const sources = await resolveScanSources();
        const entryGroups = await Promise.all(sources.map((s) => listLnkEntries(s)));
        const entries: ScanEntry[] = [
          ...new Map(entryGroups.flat().map((e) => [e.path, e])).values(),
        ];
        const signature = getScanSignature(entries);
        scanProgress.report({ done: entries.length, total: entries.length, currentName: '' });

        // 2. 签名比对：一致则直接复用缓存富化数据（免重复扫描）
        const cached = scanCache.getCachedScan();
        if (cached?.signature === signature && cached.lnkFiles?.length) {
          await this.applyResult(cached.lnkFiles);
          scanProgress.report({
            status: 'done',
            phase: 'scan',
            done: cached.lnkFiles.length,
            total: cached.lnkFiles.length,
            currentName: '',
          });
          return;
        }

        // 3. 不一致 → 增量 diff，仅处理新增/变更项
        const diff = buildLnkDiff(cached?.lnkFiles, entries);
        const pending = diff.toProcess;
        const total = pending.length;
        scanProgress.report({ status: 'running', phase: 'icon', done: 0, total, currentName: '' });
        const processed = await downloadDesktopLnkIcon(pending, (p) => {
          scanProgress.report({
            phase: 'icon',
            done: p.done,
            total: p.total,
            currentName: p.currentName,
          });
        });

        // 4. 合并 reused + processed，剔除删除项；targetPath 桌面优先去重已在提取层完成
        const merged = mergeScanResult(diff, processed);
        scanCache.setCachedScan({ signature, lnkFiles: merged, updatedAt: +new Date() });
        await this.applyResult(merged);
        scanProgress.report({ status: 'done', phase: 'icon', done: total, total, currentName: '' });
      } catch (err) {
        // 5. 失败兜底：保留现有 store（不阻塞启动），仅上报 error
        scanProgress.report({
          status: 'error',
          error: err instanceof Error ? err.message : String(err),
        });
      } finally {
        this.initPromise = null;
      }
    })();

    return this.initPromise;
  }

  // 统一写入 DesktopTrayLnk 与 DesktopLnk 两套 store（缓存唯一权威，store 派生）
  private async applyResult(list: LnkFiles[]): Promise<void> {
    this.updateDesktopTrayLnkStore({
      createTime: +new Date(),
      updateTime: +new Date(),
      lnkFiles: list,
    });
    await DesktopLnk.init(list, { skipExtract: true });
  }

  async get(id: string) {
    const { lnkFiles = [] } = this.getDesktopTrayLnk();

    return lnkFiles.find((res) => res.id === id);
  }

  // info 查询托盘图标相关配置
  public async queryAll(): Promise<LnkFiles[]> {
    const { lnkFiles } = this.getDesktopTrayLnk();

    if (!lnkFiles) {
      await this.init();
      return await this.queryAll();
    }
    return lnkFiles;
  }

  //info 全量更新所有托盘图标缓存数据
  private updateDesktopTrayLnkStore(
    projectDatas: Partial<DesktopTrayLnkModel>,
  ) {
    const { modelKey } = this;

    const data = this.getDesktopTrayLnk() || {};

    this.setStore<DesktopTrayLnkModel>(modelKey, {
      updateTime: +new Date(),
      ...data,
      ...projectDatas,
    });
  }

  // info 获取所有托盘图标缓存数据
  private getDesktopTrayLnk(): DesktopTrayLnkModel {
    const { modelKey } = this;

    return (
      this.getStore<DesktopTrayLnkModel>(modelKey) ||
      ({} as DesktopTrayLnkModel)
    );
  }
}

export const DesktopTrayLnk = new DesktopTrayLnkClass();
