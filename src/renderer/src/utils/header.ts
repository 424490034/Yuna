import { AxiosResponse } from 'axios';
import { Header } from '../consts/request';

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

export const pageSizeOf = header<number>(Header.Size);
export const currentPageOf = header<number>(Header.Page);
export const totalElementsOf = header<number>(Header.Total);
