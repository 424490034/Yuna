import { StoreStorageKey } from '../../../../consts';
import { ListModel } from '../listModel';
import { VideoTaskStatus } from '../../types/video/taskStatus';

export type GeneralProgressItemMeta = {
  name: string;
  videoPath: string;
  audioPath: string;
  subtitlePath?: string;
};

export type GeneralProgressItem = {
  progress: number;
  status: VideoTaskStatus;
  createTime?: number;
  updateTime?: number;
  meta: GeneralProgressItemMeta;
};

export type GeneralProgressStore = {
  items: Record<string, GeneralProgressItem>;
  createTime?: number;
  updateTime?: number;
};

class GeneralProgressStoreClass extends ListModel {
  modelKey = StoreStorageKey.GeneralProgressStore;

  public add(uuid: string, item: GeneralProgressItem) {
    const now = +new Date();
    const store =
      this.getStore<GeneralProgressStore>(this.modelKey) ||
      ({ items: {}, createTime: now, updateTime: now } as GeneralProgressStore);
    const next: GeneralProgressStore = {
      items: {
        ...store.items,
        [uuid]: { ...item, createTime: item.createTime ?? now, updateTime: now },
      },
      updateTime: now,
      createTime: store.createTime ?? now,
    };
    this.setStore<GeneralProgressStore>(this.modelKey, next);
  }

  public update(uuid: string, partial: Partial<GeneralProgressItem>) {
    const store = this.getStore<GeneralProgressStore>(this.modelKey);
    if (!store || !store.items[uuid]) return;
    const now = +new Date();
    const nextTarget: GeneralProgressItem = {
      ...store.items[uuid],
      ...partial,
      updateTime: now,
    };
    const next: GeneralProgressStore = {
      items: {
        ...store.items,
        [uuid]: nextTarget,
      },
      updateTime: now,
      createTime: store.createTime ?? now,
    };
    this.setStore<GeneralProgressStore>(this.modelKey, next);
  }

  public remove(uuid: string) {
    const store = this.getStore<GeneralProgressStore>(this.modelKey);
    if (!store || !store.items[uuid]) return;
    const now = +new Date();
    const items = { ...store.items };
    delete items[uuid];
    const next: GeneralProgressStore = {
      items,
      updateTime: now,
      createTime: store.createTime ?? now,
    };
    this.setStore<GeneralProgressStore>(this.modelKey, next);
  }

  public clear() {
    const now = +new Date();
    this.setStore<GeneralProgressStore>(this.modelKey, {
      items: {},
      updateTime: now,
      createTime: now,
    });
  }

  public get(uuid: string): GeneralProgressItem | undefined {
    const store = this.getStore<GeneralProgressStore>(this.modelKey);
    return store?.items?.[uuid];
  }

  public query(): GeneralProgressStore {
    const store = this.getStore<GeneralProgressStore>(this.modelKey);
    return (
      store || ({ items: {}, createTime: +new Date(), updateTime: +new Date() } as GeneralProgressStore)
    );
  }
}

export const GeneralProgress = new GeneralProgressStoreClass();
