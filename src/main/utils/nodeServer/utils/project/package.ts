import { parsePackage } from '../../../xlOrder';

/**
 * @function 获取指定项目的package的数据
 * @param projectPath 对应项目路径
 * @return package数据
 */
export async function getPackage(projectPath: string) {
  const { isError, data } = await parsePackage(projectPath);

  if (isError) {
    return {};
  }
  return data;
}
