export enum ResourcesType {
  All = 'all',
  Local = 'local',
  PlayList = 'playList',
}

export const ResourcesTypeDict = {
  [ResourcesType.All]: '全部资源',
  [ResourcesType.Local]: '本地资源',
  [ResourcesType.PlayList]: '歌单合辑',
};

export const ResourcesTypeOptions = [
  {
    label: ResourcesTypeDict[ResourcesType.All],
    value: ResourcesType.All,
  },
  {
    label: ResourcesTypeDict[ResourcesType.Local],
    value: ResourcesType.Local,
  },
  {
    label: ResourcesTypeDict[ResourcesType.PlayList],
    value: ResourcesType.PlayList,
  },
];
