import { MenuData, MenuDef } from '../../reducers/menu';

export const AppMenuDataConfig: MenuData = {
  width: '310px',
  secwid: '200px',
};

export const AppMenus: MenuDef[] = [
  {
    name: '打开',
    action: 'performApp',
    payload: 'open',
  },
  {
    name: '管理员身份运行',
    action: 'performApp',
    payload: 'open',
    icon: 'win/shield',
  },
  {
    name: '打开文件位置',
    dsb: true,
  },
  {
    name: '从开始菜单取消固定',
    dsb: true,
  },
  {
    name: '压缩为ZIP文件',
    dsb: true,
  },
  {
    name: '复制路径',
    dsb: true,
  },
  {
    name: '属性',
    dsb: true,
  },
  {
    type: 'hr',
  },
  {
    name: '删除快捷方式',
    action: 'performApp',
    payload: 'delshort',
  },
  {
    name: '删除',
    action: 'delApp',
    payload: 'delete',
  },
];
