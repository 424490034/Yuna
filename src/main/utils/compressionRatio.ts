// info 压缩比计算
import * as fs from 'fs';

export function compressionRatio(
  sourceFile: string,
  newFile: string
):
  | { compressionRatio: string; sourceSize: number; newSize: number }
  | undefined {
  // 获取源文件和新文件的大小
  const sourceSize = fs.statSync(sourceFile).size;
  const newSize = fs.statSync(newFile).size;

  // 计算减少的百分比并保留两位小数
  const compressionRatio = (
    ((sourceSize - newSize) / sourceSize) *
    100
  ).toFixed(2);

  return {
    compressionRatio,
    sourceSize,
    newSize,
  };
}
