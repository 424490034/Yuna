/** 格式化文件大小 */
export const formatFileSize = (size: number) => {
  if (size >= 1024 * 1024 * 1024) {
    return `${(size / 1024 / 1024 / 1024).toFixed(2)}GB`;
  }

  if (size >= 1024 * 1024) {
    return `${(size / 1024 / 1024).toFixed(1)}MB`;
  }

  return `${Math.max(1, Math.round(size / 1024))}KB`;
};

/** 格式化时间 */
export const formatTime = (time?: number) => {
  if (!time) {
    return '未记录';
  }

  return new Date(time).toLocaleString();
};

/** 格式化会话有效期 */
export const formatExpiresText = (expiresAt?: number) => {
  if (!expiresAt) {
    return '请输入桌面端连接码完成连接';
  }

  return `会话有效期至 ${new Date(expiresAt).toLocaleTimeString()}`;
};
