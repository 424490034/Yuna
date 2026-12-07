import type { DownloadTaskSourceId } from '../../../../../../shared/download/taskSource'
import type { DownloadTaskGroupMeta } from '../../../../../../shared/download/taskGroup'

/**
 * Aria2任务信息数据结构
 * 统一用TaskInfo接口定义，供所有aria2查询接口使用
 */
export interface TaskInfo {
  gid: string;
  /** 下载来源（IDE 内部下载徽标） */
  source?: DownloadTaskSourceId;
  /** IDE 下载批次 */
  group?: DownloadTaskGroupMeta;
  status: string;
  totalLength: string;
  completedLength: string;
  uploadLength: string;
  bitfield?: string;
  downloadSpeed: string;
  uploadSpeed: string;
  infoHash?: string;
  numSeeders?: string;
  seeder?: string;
  pieceLength?: string;
  numPieces?: string;
  connections: string;
  errorCode?: string;
  errorMessage?: string;
  followedBy?: string[];
  following?: string;
  belongsTo?: string;
  dir: string;
  files: Array<{
    index: string;
    path: string;
    length: string;
    completedLength: string;
    selected: string;
    uris?: Array<{
      uri: string;
      status: string;
    }>;
  }>;
  bittorrent?: {
    announceList?: string[][];
    comment?: string;
    creationDate?: number;
    mode?: string;
    info?: {
      name?: string;
    };
  };
  verifiedLength?: string;
  verifyIntegrityPending?: string;
}
