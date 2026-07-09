import { OrderRunStatusKeys } from '../consts/order';

export function validateOrderStatus(
  value: OrderRunStatusKeys,
  dict?: Partial<Record<OrderRunStatusKeys, string>>
) {
  if (value && value === OrderRunStatusKeys.Error) {
    return Promise.reject(dict?.[value] ?? '指令运行错误');
  }
  if (!value) {
    return Promise.reject('请进行项目下载');
  }
  return Promise.resolve();
}
