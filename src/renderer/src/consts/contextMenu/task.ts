import { MenuData, MenuDef } from '../../reducers/menu';

export const TaskMenuDataConfig: MenuData = {
  width: '220px',
  secwid: '120px',
  ispace: false, // info 显示菜单中图标的空间
};

export const TaskMenus: MenuDef[] = [
  {
    name: '任务栏对齐方式',
    opts: [
      {
        name: '靠左',
        action: 'changeTaskAlign',
        payload: 'left',
      },
      {
        name: '居中',
        action: 'changeTaskAlign',
        payload: 'center',
        dot: true,
      },
    ],
  },
  {
    type: 'hr',
  },
  {
    name: '搜索',
    opts: [
      {
        name: '展示',
        action: 'TASKSRCH',
        payload: true,
      },
      {
        name: '隐藏',
        action: 'TASKSRCH',
        payload: false,
      },
    ],
  },
  {
    name: '窗口拖动',
    opts: [
      {
        name: '展示',
        action: 'TASKWIDG',
        payload: true,
      },
      {
        name: '隐藏',
        action: 'TASKWIDG',
        payload: false,
      },
    ],
  },
];
