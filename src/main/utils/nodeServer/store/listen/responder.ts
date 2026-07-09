import { StoreStorageKey } from '../../../../consts';
import { ListModel } from '../listModel';

class ListenToResponderStoreClass extends ListModel {
  modelKey = StoreStorageKey.ListenToResponderStore;

  getName() {
    return this.getStore<string>(this.modelKey);
  }

  setName(name: string) {
    this.setStore<string>(this.modelKey, name);
  }
}

export const ListenToResponderStore = new ListenToResponderStoreClass();
