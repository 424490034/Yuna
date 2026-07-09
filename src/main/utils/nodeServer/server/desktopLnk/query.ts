import { DesktopLnk } from '../../store/desktopLnk';
import { LnkFiles } from '../../types/desktopLnk';

export type DesktopLnkQueryResponse = {
  lnkFiles: LnkFiles[];
};

// info 查询
export default async (): Promise<DesktopLnkQueryResponse> => {
  const results = await DesktopLnk.queryAll();

  return {
    lnkFiles: results,
  };
};
