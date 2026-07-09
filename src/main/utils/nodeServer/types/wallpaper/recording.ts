// info 录音默认配置数据模型
type RecordingConfigModel = {
  id: number;
  // info 是否默认开启麦克风
  microphoneEnabled: number;
  // info 是否默认开启系统音频
  systemAudioEnabled: number;
  // info 创建时间
  createTime: number;
  // info 更新时间
  updateTime: number;
};

// info 录音历史数据模型
type RecordingHistoryModel = {
  id: number;
  // info 录音标题
  title: string;
  // info 文件路径
  filePath: string;
  // info 文件名
  fileName: string;
  // info 录音时长(秒)
  duration: number;
  // info 文件大小(字节)
  fileSize: number;
  // info 音频格式
  mimeType: string;
  // info 音频来源
  audioSource: string;
  // info 是否暂停后继续录制
  pausedCount: number;
  // info 创建时间
  createTime: number;
  // info 更新时间
  updateTime: number;
};

// info 录音默认配置查询请求
export type RecordingConfigQueryRequest = Record<string, never>;

// info 录音默认配置更新请求
export type RecordingConfigUpdateRequest = {
  data: Partial<Omit<RecordingConfigModel, 'id' | 'createTime' | 'updateTime'>>;
};

// info 录音历史分页查询请求
export type RecordingHistoryQueryRequest = {
  page: number;
  pageSize: number;
};

// info 录音历史新增请求
export type RecordingHistoryCreateRequest = {
  data: Omit<RecordingHistoryModel, 'id' | 'createTime' | 'updateTime'>;
};

// info 录音历史删除请求
export type RecordingHistoryDeleteRequest = {
  id: number;
};

export type {
  RecordingConfigModel,
  RecordingHistoryModel,
};
