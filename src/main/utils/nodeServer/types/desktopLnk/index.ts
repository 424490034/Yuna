export type LnkFiles = {
  lnkPath: string;
  name?: string;
  iconPath: string;
  id: string;
  targetPath: string;
};

export type DesktopLnkModel = {
  createTime?: number;
  updateTime?: number;
  lnkFiles: LnkFiles[];
  loading: boolean;
};

export type DesktopTrayLnkModel = {
  createTime?: number;
  updateTime?: number;
  lnkFiles?: LnkFiles[];
  loading: boolean;
};
