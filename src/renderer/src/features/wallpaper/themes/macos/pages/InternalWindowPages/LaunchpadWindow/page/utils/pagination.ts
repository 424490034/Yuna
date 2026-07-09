import { LaunchpadAppItem } from '../types';

export const getLaunchpadPages = (params: {
  apps: LaunchpadAppItem[];
  pageSize: number;
}): LaunchpadAppItem[][] => {
  const pages: LaunchpadAppItem[][] = [];

  for (let index = 0; index < params.apps.length; index += params.pageSize) {
    pages.push(params.apps.slice(index, index + params.pageSize));
  }

  return pages.length > 0 ? pages : [[]];
};
