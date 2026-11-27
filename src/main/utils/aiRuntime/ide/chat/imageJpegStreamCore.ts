/**
 * imageJpegStreamCore — JPEG 码流完整性纯核心
 * 按段长度与熵编码字节填充规则走查标记，判断码流是否抵达 EOI。
 * 截断文件（扫码中途结束）与损坏标记会明确返回 false。
 */

/** 无长度字段的独立标记：TEM 与 RST0-RST7 */
function isStandaloneMarker(marker: number): boolean {
  return marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7);
}

/**
 * 判断 JPEG 字节是否完整抵达 EOI 标记。
 * 尾部附加的元数据（MPF、动态照片等）不影响判定。
 * @param bytes JPEG 原始字节
 * @returns 是否完整
 */
export function isJpegStreamComplete(bytes: Uint8Array): boolean {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    return false;
  }
  let offset = 2;
  while (offset < bytes.length) {
    // info 标记必须由 0xFF 起始（填充字节允许连续出现）
    if (bytes[offset] !== 0xff) {
      return false;
    }
    let markOffset = offset + 1;
    while (markOffset < bytes.length && bytes[markOffset] === 0xff) {
      markOffset += 1;
    }
    if (markOffset >= bytes.length) {
      return false;
    }
    const marker = bytes[markOffset] ?? 0;
    if (marker === 0xd9) {
      return true;
    }
    offset = markOffset + 1;
    if (isStandaloneMarker(marker)) {
      continue;
    }
    // info 嵌套 SOI 不可能出现在正常码流的段序列中
    if (marker === 0xd8) {
      return false;
    }
    if (offset + 1 >= bytes.length) {
      return false;
    }
    const segmentLength = ((bytes[offset] ?? 0) << 8) | (bytes[offset + 1] ?? 0);
    if (segmentLength < 2) {
      return false;
    }
    offset += segmentLength;
    if (offset > bytes.length) {
      return false;
    }
    if (marker !== 0xda) {
      continue;
    }
    // info 熵编码段：FF00 为字节填充，RSTn 为独立标记，其余 FFxx 开启下一段
    while (true) {
      const next = bytes.indexOf(0xff, offset);
      if (next < 0) {
        return false;
      }
      let scan = next + 1;
      while (scan < bytes.length && bytes[scan] === 0xff) {
        scan += 1;
      }
      if (scan >= bytes.length) {
        return false;
      }
      const code = bytes[scan] ?? 0;
      if (code === 0x00 || (code >= 0xd0 && code <= 0xd7)) {
        offset = scan + 1;
        continue;
      }
      offset = next;
      break;
    }
  }
  return false;
}
