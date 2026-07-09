// info 乐享壁纸播放列表 - 主表
export type DesktopVideoPlayListType = {
  // info 自增id
  id: number;
  // info 列表名称
  name: string;
  // info 列表排序
  sort: number;
  // info 最后修改时间
  updateTime?: number;
  // info 创建时间
  createTime?: number;
};

// info 乐享壁纸绑定映射表 -
// info 播放列表子表 (模式: 多对多设计 只绑定id 详情到 视频表查询)
export type DesktopVideoPlayToListType = {
  // info 自增id
  id: number;
  // info 视频播放列表映射id
  listId: number;
  // info 绑定壁纸id
  wallpaperId: number;
  // info 最后修改时间
  updateTime?: number;
  // info 创建时间
  createTime?: number;
};

export type DesktopVideoPlayListInsert = Pick<
  DesktopVideoPlayListType,
  'name'
> & {
  sort?: number;
};

export type DesktopVideoPlayToBindList = Pick<
  DesktopVideoPlayToListType,
  'listId' | 'wallpaperId'
>;
