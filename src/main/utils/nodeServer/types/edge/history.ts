// info Edge历史记录数据库模型
export interface EdgeHistoryModel {
  // info 历史记录唯一标识
  id: string;
  // info 原始链接
  url: string;
  // info 标准化链接
  normalizedUrl: string;
  // info 页面标题
  title: string;
  // info 页面图标
  favicon?: string;
  // info 访问次数
  visitCount: number;
  // info 首次访问时间
  firstVisitedAt: number;
  // info 最近访问时间
  lastVisitedAt: number;
  // info 创建时间
  createTime: number;
  // info 更新时间
  updateTime: number;
}

// info Edge历史记录查询请求
export interface EdgeHistoryQueryRequest {
  // info 当前页码
  page: number;
  // info 每页数量
  pageSize: number;
  // info 搜索关键词
  keyword?: string;
}

// info Edge历史记录写入请求
export interface EdgeHistoryRecordRequest {
  // info 原始链接
  url: string;
  // info 页面标题
  title?: string;
  // info 页面图标
  favicon?: string;
  // info 访问时间
  visitedAt?: number;
}

// info Edge历史记录删除请求
export interface EdgeHistoryDeleteRequest {
  // info 历史记录ID
  historyId: string;
}

// info Edge历史记录清空请求
export type EdgeHistoryClearRequest = Record<string, never>;
