import React from 'react';
import { Menu } from '../../consts/menu';
import { getMenuRoutes } from '../menu';

const FakedMenus: Menu[] = [
  {
    title: '运力管理',
    path: 'drivers',
    icon: 'icon',
    children: [
      {
        title: '外协运力',
        path: '/drivers/external',
        page: <></>,
      },
    ],
  },
];

it('should return routes given recursive menu', () => {
  const routes = getMenuRoutes(FakedMenus);

  expect(routes.length).toBe(1);
  expect(routes[0].props.path).toBe('/drivers/external');
});
