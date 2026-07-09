import { StoreStorageKey } from '../../../../consts';
import { SystemFile } from '../../../../consts/fileType';
import { QuickQueryRequest } from '../../server/systemFile/quickQuery';
import { PageTypeProps } from '../../types';
import { SystemFileType } from '../../types/systemFile';
import { ListModel } from '../listModel';

class QuickOpenListModelClass extends ListModel {
  modelKey = StoreStorageKey.SystemQuickOpenStore;

  // info 新增系统右键开启任务
  public add(quickData: SystemFile) {
    const list = this.getQuickOpenList();

    this.updateQuickOpenListStore([
      ...list,
      {
        ...quickData,
        createTime: +new Date(),
        id: this.getId(),
      },
    ]);

    return;
  }

  // info 查询指定id信息
  public detail({ id }: { id: string }) {
    const list = this.getQuickOpenList();

    return list.find((item) => item.id === id);
  }

  // info 查询分页项目信息
  public queryFilter({ page, pageSize, status }: QuickQueryRequest) {
    const list = this.getQuickOpenList();

    if (status) {
      const filterList = list.filter((item) => item.type === status);

      return {
        list: this.paginate({ page, pageSize, list: filterList }),
        page,
        pageSize,
        total: filterList.length,
      };
    }

    return {
      list: this.paginate({ page, pageSize, list }),
      page,
      pageSize,
      total: list.length,
    };
  }

  // info 查询分页项目信息
  public query({ page, pageSize }: PageTypeProps) {
    const list = this.getQuickOpenList();

    return {
      list: this.paginate({ page, pageSize, list }),
      page,
      pageSize,
      total: list.length,
    };
  }

  // info 移除指定埋点数据
  public remove(id: string) {
    const list = this.getQuickOpenList();

    const newList = list.filter((item) => item.id !== id);

    this.updateQuickOpenListStore(newList);
  }

  // warning 移除全部数据 高危操作
  public removeAll() {
    this.updateQuickOpenListStore([]);
  }

  //info 全量更新埋点数据
  private updateQuickOpenListStore(projectDatas: SystemFileType[]) {
    const { modelKey } = this;

    this.setStore<SystemFileType[]>(modelKey, projectDatas);
  }

  // info 获取所有埋点数据
  private getQuickOpenList(): SystemFileType[] {
    const { modelKey } = this;

    return this.getStore<SystemFileType[]>(modelKey) ?? [];
  }
}

// info 默认导出单例模式
export const QuickOpenListModel = new QuickOpenListModelClass();
