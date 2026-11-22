import { dedupeUris } from './uriPolicy';

/** 单个 aria2 addUri 任务计划 */
export interface AddUriTaskPlan {
  /** 任务地址；多个地址表示同一任务的镜像 */
  uris: string[];
  /** 首个地址在原始输入中的下标，用于失败定位 */
  sourceIndex: number;
}

/**
 * 规划 addUri 任务
 * 相同归一化地址只创建一个任务；指定输出文件名时，多个地址视为同一任务镜像
 * @param uris 归一化地址列表
 * @param mirrors 是否将全部地址视为同一任务镜像
 * @returns 任务计划列表
 */
export const planAddUriTasks = (
  uris: readonly string[],
  mirrors: boolean,
): AddUriTaskPlan[] => {
  const unique = dedupeUris(uris).map((uri) => ({
    uri,
    index: uris.indexOf(uri),
  }));

  if (unique.length === 0) {
    return [];
  }
  if (mirrors && unique.length > 1) {
    return [
      {
        uris: unique.map((item) => item.uri),
        sourceIndex: unique[0].index,
      },
    ];
  }
  return unique.map((item) => ({
    uris: [item.uri],
    sourceIndex: item.index,
  }));
};
