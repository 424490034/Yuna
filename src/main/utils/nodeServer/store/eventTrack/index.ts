import { ListModel } from '../listModel';

class EventTrackClass extends ListModel {
  // info 新增数据埋点
  add() {
    return true;
  }

  // info 埋点列表查询
  list() {
    return this.paginate({
      list: [],
      page: 1,
      pageSize: 20,
    });
  }

  // info 删除埋点数据
  remove() {
    return true;
  }

  // info 修改埋点数据
  update() {
    return true;
  }
}

export const EventTrack = new EventTrackClass();
