/** ide 独立页面 — 分页响应头解析工具 */
import { AxiosResponse } from 'axios';
import { Header } from '../consts/request';

/** 从响应头提取指定字段值，数字自动转换 */
const header =
  <T extends string | number>(name: Header) =>
  (res?: AxiosResponse): T | undefined => {
    const value = res?.headers[name];
    if (!value) {
      return;
    }

    const numValue = Number.parseFloat(value);
    // eslint-disable-next-line consistent-return
    return (Number.isNaN(numValue) ? value : numValue) as T;
  };

/** 分页大小 */
export const pageSizeOf = header<number>(Header.Size);
/** 当前页码 */
export const currentPageOf = header<number>(Header.Page);
/** 总条数 */
export const totalElementsOf = header<number>(Header.Total);
