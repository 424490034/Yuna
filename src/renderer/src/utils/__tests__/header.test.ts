import { AxiosResponse } from 'axios';
import { Header } from '../../consts/request';
import { currentPageOf, pageSizeOf, totalElementsOf } from '../header';

describe('pageSize', () => {
  it('should return pageSize given in response', () => {
    const result = pageSizeOf({
      headers: { [Header.Size]: '13' },
    } as unknown as AxiosResponse);

    expect(result).toBe(13);
  });

  it('should return undefined when not presented', () => {
    const result = pageSizeOf({
      headers: { [Header.Page]: '13' },
    } as unknown as AxiosResponse);

    expect(result).toBe(undefined);
  });
});

describe('currentPage', () => {
  it('should return currentPage given in response', () => {
    const result = currentPageOf({
      headers: { [Header.Page]: '3' },
    } as unknown as AxiosResponse);

    expect(result).toBe(3);
  });

  it('should return undefined when not presented', () => {
    const result = currentPageOf({
      headers: { [Header.Size]: '13' },
    } as unknown as AxiosResponse);

    expect(result).toBe(undefined);
  });
});

describe('totalElements', () => {
  it('should return totalElements given in response', () => {
    const result = totalElementsOf({
      headers: { [Header.Total]: '2' },
    } as unknown as AxiosResponse);

    expect(result).toBe(2);
  });

  it('should return undefined when not presented', () => {
    const result = totalElementsOf({
      headers: { [Header.Size]: '13' },
    } as unknown as AxiosResponse);

    expect(result).toBe(undefined);
  });
});
