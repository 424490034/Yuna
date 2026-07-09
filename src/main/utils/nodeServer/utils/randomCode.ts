export function randomCode(length = 5): string {
  // 生成首字母（大小写均可）
  const letters = 'abcdefghijklmnopqrstuvwxyz';
  const firstChar = letters[Math.floor(Math.random() * letters.length)];

  // 生成后5位字符集（数字+字母）
  const charset = 'abcdefghijklmnopqrstuvwxyz';

  // 生成后5位字符
  let remaining = '';
  for (let i = 0; i < length; i++) {
    remaining += charset[Math.floor(Math.random() * charset.length)];
  }

  return firstChar + remaining;
}
