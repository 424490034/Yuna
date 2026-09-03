// info 基础字符串工具（零依赖，供 bin 等模块直接导入，避免桶循环依赖）

export const strip = function (text: string, replace: string) {
  let i = 0,
    j = text.length - 1;
  while (text[i] === replace) i++;
  while (text[j] === replace) j--;
  return text.slice(i, j + 1);
};

export const count = function (text: string, replace: string) {
  let result = 0,
    i = 0;
  for (i; i < text.length; i++) if (text[i] == replace) result++;
  return result;
};
