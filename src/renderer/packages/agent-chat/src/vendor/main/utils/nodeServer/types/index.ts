export type PageTypeProps = {
  page: string | number;
  pageSize: string | number;
};

export type MonthFilterProps = {
  year: number;
  month: number;
  week?: number;
};

export enum ProjectFilterKeys {
  Week = 'WEEK',
  Month = 'MONTH',
  All = 'ALL',
}

export type FilterTimeType = 'updateTime' | 'createTime';

export type StoreInitData = {
  id: string; // desc 项目id
  createTime?: number;
  updateTime?: number;
};

export type DLNAUploadConfigType = {
  uploadDir?: string;
  maxFileSizeMB?: number;
  createTime?: number;
  updateTime?: number;
};

export const DefaultDLNAUploadConfig: DLNAUploadConfigType = {
  maxFileSizeMB: 3000,
};

export type DLNARemoteUploadRecord = {
  id: string;
  originalName: string;
  storedName: string;
  absolutePath: string;
  size: number;
  mimeType: string;
  mediaUrl: string;
  mediaUrlExpiresAt: number;
  uploadedAt: number;
  lastCastAt?: number;
};

/** DLNA 遥控器远程配置 */
export type DLNARemoteConfig = {
  allowSystemOpen: boolean;
};

export type DLNARemoteConnectionConfig = {
  connectionCode: string;
  authVersion: number;
  createTime?: number;
  updateTime?: number;
  allowSystemOpen?: boolean;
};

export type DLNARemoteSession = {
  accessToken: string;
  createdAt: number;
  expiresAt: number;
  renewCount: number;
  renewedAt?: number;
  selectedDeviceLocation?: string;
  authVersion: number;
};

export type ControlInitData = {
  createTime?: number;
  updateTime?: number;
};

export enum SwitchStatus {
  On = 'on',
  Off = 'off',
}
