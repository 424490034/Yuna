import * as R from 'ramda';
import React, { type JSX } from 'react';
import { Route } from 'react-router-dom';
import { Menu } from '../consts/menu';

const toMenuRoute = ({ path, page }: Menu) =>
  page ? <Route key={path} path={path} element={page} /> : undefined;

export const getMenuRoutes = (menus?: Menu[]): JSX.Element[] => {
  const nestedRoutes =
    menus?.map((menu) => [
      toMenuRoute(menu),
      ...getMenuRoutes(menu.children),
    ]) ?? [];

  return R.flatten(nestedRoutes).filter(
    (v: JSX.Element | undefined): v is JSX.Element => !!v
  );
};
