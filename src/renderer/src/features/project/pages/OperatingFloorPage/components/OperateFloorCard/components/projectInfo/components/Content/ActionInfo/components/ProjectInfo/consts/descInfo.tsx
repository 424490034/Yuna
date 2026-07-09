import { DescriptionsItemType } from 'antd/es/descriptions';

export const DescItems: Omit<DescriptionsItemType, 'children'>[] = [
  {
    key: 'projectName',
    label: '项目名称',
    span: 2,
  },
  {
    key: 'projectType',
    label: '项目类型',
  },
  {
    key: 'projectLocalPath',
    label: '项目git路径',
    span: 2,
  },
  {
    key: 'isTray',
    label: '开启托盘',
  },
  {
    key: 'customOrders',
    label: '自定义快捷指令',
    span: 3,
  },
  {
    key: 'packageScripts-scripts',
    label: '项目内指令',
    span: 3,
  },
  {
    key: 'projectLocalPath',
    label: '项目本地路径',
  },

  {
    key: 'createTime',
    label: '添加项目时间',
  },
  {
    key: 'updateTime',
    label: '上次修改时间',
  },
];

export const WebDescItems: Omit<DescriptionsItemType, 'children'>[] = [
  {
    key: 'webProjectType',
    label: 'web项目类型',
  },
  {
    key: 'webInitStart',
    label: '默认启动指令',
  },
  {
    key: 'webInitBuild',
    label: '默认构建指令',
  },
];
