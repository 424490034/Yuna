import type { CommonFilesBreadcrumbItem } from '../types';

// info 正规化路径分隔符
export const normalizeDisplayPath = (path: string): string => {
  return path.replace(/\\/g, '/');
};

// info 获取路径最后一级名称
export const getCommonFilePathName = (path: string): string => {
  const normalizedPath = normalizeDisplayPath(path);
  const parts = normalizedPath.split('/').filter(Boolean);

  return parts[parts.length - 1] ?? path;
};

// info 构造当前路径面包屑
export const buildCommonFilesBreadcrumbs = (params: {
  rootPath: string;
  rootLabel: string;
  currentPath: string;
}): CommonFilesBreadcrumbItem[] => {
  const normalizedRoot = normalizeDisplayPath(params.rootPath);
  const normalizedCurrent = normalizeDisplayPath(params.currentPath);
  const relativePath = normalizedCurrent.startsWith(normalizedRoot)
    ? normalizedCurrent.slice(normalizedRoot.length).replace(/^\//, '')
    : '';

  const crumbs: CommonFilesBreadcrumbItem[] = [
    {
      name: params.rootLabel,
      path: params.rootPath,
      isRoot: true,
    },
  ];

  if (!relativePath) return crumbs;

  relativePath.split('/').filter(Boolean).reduce((basePath, name) => {
    const nextPath = `${basePath}/${name}`;

    crumbs.push({
      name,
      path: nextPath,
      isRoot: false,
    });

    return nextPath;
  }, normalizedRoot);

  return crumbs;
};
