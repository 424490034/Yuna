/**
 * 清理和标准化软件名称
 */
export function cleanSoftwareName(name: string): string {
  if (!name || typeof name !== 'string') return '';

  let cleanName = name.trim().replace(/\s+/g, ' ');

  try {
    if (
      /[\u0080-\u00FF]{2,}/.test(cleanName) &&
      !/[\u4e00-\u9fff]/.test(cleanName)
    ) {
      // 实际项目中应使用iconv-lite进行编码转换
      // 此处简化处理，仅作示例
      const buffer = Buffer.from(cleanName, 'binary');
      cleanName = buffer.toString('utf8');
    }
  } catch {
    // ignore
  }

  cleanName = cleanName.replace(/\s+v?\d+(\.\d+)*\s*$/, '');

  const suffixesToRemove = [
    '\\(User\\)',
    '\\(用户\\)',
    '\\(x64\\)',
    '\\(x86\\)',
    '\\(32位\\)',
    '\\(64位\\)',
    '\\(32-bit\\)',
    '\\(64-bit\\)',
    '\\(个人版\\)',
    '\\(专业版\\)',
    '\\(企业版\\)',
  ];

  suffixesToRemove.forEach((suffix) => {
    cleanName = cleanName.replace(new RegExp(suffix, 'gi'), '').trim();
  });

  return cleanName;
}
