import { StoreStorageKey } from '../../../../../consts';
import { ListModel } from '../../listModel';
import { ComposeTaskConfig } from '../../../types/video/compose';

class ComposeTaskConfigStoreClass extends ListModel {
  modelKey = StoreStorageKey.VideoComposeTaskConfigStore;

  public query(): ComposeTaskConfig {
    return (
      this.getStore<ComposeTaskConfig>(this.modelKey) || {
        autoCompose: false,
        composing: false,
        fontsDir: '',
        createTime: +new Date(),
        updateTime: +new Date(),
      }
    );
  }

  public edit(config: Partial<ComposeTaskConfig>): ComposeTaskConfig {
    const current = this.query();
    const next: ComposeTaskConfig = {
      ...current,
      ...config,
      updateTime: +new Date(),
    };
    this.setStore<ComposeTaskConfig>(this.modelKey, next);
    return next;
  }
}

export const ComposeTaskConfigModel = new ComposeTaskConfigStoreClass();
