// info UTF-16 surrogate pair 安全分页工具
// info 同步自 cherry-studio src/main/ai/utils/textPaging.ts
// info 避免在代理对中间切分导致乱码
// info 被 attachmentRouting（eager inline cap）和 fileLookup（read_file 分页）共用

// info 计算安全的分页结束位置
// info 当 end 落在高代理项（0xd800-0xdbff）时退回一个 code unit
// info 避免切断代理对导致乱码
export function surrogateSafeEnd(text: string, end: number): number {
  if (end > 0 && end < text.length) {
    // info 检查 end-1 位置是否为高代理项（代理对的前半部分）
    const code = text.charCodeAt(end - 1);
    if (code >= 0xd800 && code <= 0xdbff) {
      return end - 1;
    }
  }
  return end;
}
