// info 渠道消息去重器
// info 基于 externalMessageId 做幂等去重，防止 webhook 重复投递
class ChannelMessageDeduplicator {
  // info 已处理消息 ID 集合
  private seenIds: Set<string> = new Set();

  // info 最大缓存数量
  private maxSize: number = 10000;

  // info 清理时间间隔（毫秒）
  private cleanupInterval: number = 60 * 60 * 1000;

  // info 上次清理时间
  private lastCleanup: number = Date.now();

  // info 检查并标记消息是否已处理
  // info 返回 true 表示已处理过（应跳过），false 表示首次处理
  checkAndMark(externalMessageId: string): boolean {
    this.autoCleanup();

    if (this.seenIds.has(externalMessageId)) {
      return true;
    }

    this.seenIds.add(externalMessageId);
    return false;
  }

  // info 仅检查（不标记）
  isSeen(externalMessageId: string): boolean {
    return this.seenIds.has(externalMessageId);
  }

  // info 手动清理过期记录
  private autoCleanup(): void {
    const now = Date.now();
    if (now - this.lastCleanup > this.cleanupInterval) {
      // info 超过最大缓存数量时清空旧记录
      if (this.seenIds.size > this.maxSize) {
        this.seenIds.clear();
      }
      this.lastCleanup = now;
    }
  }

  // info 清空所有记录
  clear(): void {
    this.seenIds.clear();
  }
}

// info 单例导出
export const channelMessageDeduplicator = new ChannelMessageDeduplicator();