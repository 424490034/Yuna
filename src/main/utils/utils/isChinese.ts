export function hasChineseCharacters(str: string) {
  const chineseCharRegex = /[\u4e00-\u9fff]/;
  return chineseCharRegex.test(str);
}
