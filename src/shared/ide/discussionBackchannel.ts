// info 语音讨论让位词表（渲染层 STT 文本路径与未来流式路径共用，零依赖主进程模块）
// info 短应答让位：用户以极短应答回应 AI 发言时不触发 VAD/流式打断

/** 让位词表（导出供测试与未来扩展） */
export const BACKCHANNEL_WORDS: readonly string[] = [
  '嗯',
  '嗯嗯',
  '哦',
  '哦哦',
  '啊',
  '对',
  '对对',
  '对的',
  '好',
  '好的',
  '好嘞',
  '行',
  '行8',
  'OK',
  'ok',
  'okay',
  '嗯哼',
  '诶',
  '哎',
  'yes',
  'no',
  '咦',
  '哟',
  '呃',
];

/** 清除标点与空白（中英文常见标点 + 全角空白） */
function stripPunctuation(text: string): string {
  return text.replace(/[\s。，、；：！？,.;:!?"'“”‘’（）()【\]】《》<>…·~\-—_/\\]/g, '');
}

/**
 * 判断文本是否为短应答让位词（嗯/对/好/行/哦/啊/嗯嗯/好的/对对 ≤4 字，去标点空白后）
 */
export function isBackchannel(text: string): boolean {
  const cleaned = stripPunctuation(text.trim());
  if (cleaned.length === 0 || cleaned.length > 4) {
    return false;
  }
  return BACKCHANNEL_WORDS.includes(cleaned);
}
