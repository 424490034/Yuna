import { createHash } from 'node:crypto';
import { join } from 'node:path';

/** 种子内单个文件明细 */
export interface TorrentFileDetail {
  /** 从 0 开始的文件序号 */
  index: number;
  /** 完整路径组件 */
  pathComponents: string[];
  /** 多文件任务根内相对路径，单文件为 null */
  pathInsideRoot: string | null;
  /** 文件字节数 */
  length: number;
  /** 是否为填充文件 */
  padding: boolean;
}

/** 种子元数据明细 */
export interface TorrentDetail {
  /** 任务名称 */
  name: string;
  /** info 原始字节的 sha1 小写十六进制 */
  infoHash: string;
  /** 分片大小 */
  pieceLength: number;
  /** 原始 pieces 字节 */
  pieces: Buffer;
  /** 总字节数 */
  totalLength: number;
  /** 是否多文件 */
  multiFile: boolean;
  /** 是否私有种子 */
  private: boolean;
  /** 文件明细 */
  files: TorrentFileDetail[];
}

/** bencode 节点类型 */
type BencodeKind = 'int' | 'string' | 'list' | 'dict';

/** bencode 解析节点，保留原始字节范围 */
interface BencodeNode {
  /** 节点类型 */
  kind: BencodeKind;
  /** 原始起点 */
  start: number;
  /** 原始终点 */
  end: number;
  /** 整数值 */
  intValue?: number;
  /** 字符串内容起点 */
  stringStart?: number;
  /** 字符串内容终点 */
  stringEnd?: number;
  /** 列表子项 */
  list?: BencodeNode[];
  /** 字典子项 */
  dict?: Map<string, BencodeNode>;
}

/** Windows 保留文件名 */
const RESERVED_NAME = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i;

/** 判断是否包含控制字符 */
const hasControlChar = (value: string): boolean => {
  // 逐字符检查 ASCII 控制区
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
};

/** Windows 非法字符 */
const ILLEGAL_CHAR = /[<>:"|?*]/;

/** 解析整数节点 */
const parseInteger = (buffer: Buffer, offset: number): BencodeNode => {
  // 定位整数结束符
  const end = buffer.indexOf(0x65, offset + 1);
  if (end < 0) {
    throw new Error('种子整数格式错误');
  }
  // 校验整数文本
  const text = buffer.subarray(offset + 1, end).toString('utf8');
  if (!/^-?\d+$/.test(text)) {
    throw new Error('种子整数格式错误');
  }
  // 数值必须处于安全整数范围
  const value = Number(text);
  if (!Number.isSafeInteger(value)) {
    throw new Error('种子整数超出范围');
  }
  return { kind: 'int', start: offset, end: end + 1, intValue: value };
};

/** 解析字符串节点 */
const parseString = (buffer: Buffer, offset: number): BencodeNode => {
  // 定位长度分隔符
  const colon = buffer.indexOf(0x3a, offset);
  if (colon < 0) {
    throw new Error('种子字符串格式错误');
  }
  // 校验长度文本
  const lengthText = buffer.subarray(offset, colon).toString('utf8');
  if (!/^\d+$/.test(lengthText)) {
    throw new Error('种子字符串长度错误');
  }
  // 计算内容范围
  const start = colon + 1;
  const length = Number(lengthText);
  const end = start + length;
  if (!Number.isSafeInteger(length) || end > buffer.length) {
    throw new Error('种子字符串长度超出数据范围');
  }
  return { kind: 'string', start: offset, end, stringStart: start, stringEnd: end };
};

/** 解析列表节点 */
const parseList = (buffer: Buffer, offset: number): BencodeNode => {
  // 逐项解析直到列表结束
  const list: BencodeNode[] = [];
  let cursor = offset + 1;
  while (cursor < buffer.length && buffer[cursor] !== 0x65) {
    const item = parseBencodeNode(buffer, cursor);
    list.push(item);
    cursor = item.end;
  }
  if (cursor >= buffer.length) {
    throw new Error('种子列表格式错误');
  }
  return { kind: 'list', start: offset, end: cursor + 1, list };
};

/** 解析字典节点 */
const parseDict = (buffer: Buffer, offset: number): BencodeNode => {
  // 逐键值解析直到字典结束
  const dict = new Map<string, BencodeNode>();
  let cursor = offset + 1;
  while (cursor < buffer.length && buffer[cursor] !== 0x65) {
    const key = parseBencodeNode(buffer, cursor);
    if (key.kind !== 'string') {
      throw new Error('种子字典键格式错误');
    }
    const entry = parseBencodeNode(buffer, key.end);
    dict.set(buffer.toString('utf8', key.stringStart, key.stringEnd), entry);
    cursor = entry.end;
  }
  if (cursor >= buffer.length) {
    throw new Error('种子字典格式错误');
  }
  return { kind: 'dict', start: offset, end: cursor + 1, dict };
};

/** 解析 bencode 节点 */
const parseBencodeNode = (buffer: Buffer, offset: number): BencodeNode => {
  // 越界或空数据直接拒绝
  if (offset >= buffer.length) {
    throw new Error('种子数据不完整');
  }
  const token = buffer[offset];
  if (token === 0x69) {
    return parseInteger(buffer, offset);
  }
  if (token === 0x6c) {
    return parseList(buffer, offset);
  }
  if (token === 0x64) {
    return parseDict(buffer, offset);
  }
  if (token >= 0x30 && token <= 0x39) {
    return parseString(buffer, offset);
  }
  throw new Error('不支持的种子数据类型');
};

/** 读取字符串节点文本 */
const readStringNode = (buffer: Buffer, node: BencodeNode | undefined): string => {
  // 缺失或类型不符返回空字符串
  if (!node || node.kind !== 'string') {
    return '';
  }
  return buffer.toString('utf8', node.stringStart ?? node.start, node.stringEnd ?? node.end);
};

/** 校验单个路径组件 */
const assertPathComponent = (part: string, scope: string): void => {
  // 空组件与相对路径组件均不允许
  if (!part || part === '.' || part === '..') {
    throw new Error(`${scope}包含非法路径组件`);
  }
  // 禁止分隔符、NUL 与控制字符
  if (part.includes('/') || part.includes('\\') || hasControlChar(part)) {
    throw new Error(`${scope}包含非法路径组件`);
  }
  // 禁止 Windows 非法字符、保留名与结尾点/空格
  if (
    ILLEGAL_CHAR.test(part) ||
    RESERVED_NAME.test(part) ||
    /[. ]$/.test(part)
  ) {
    throw new Error(`${scope}包含非法文件名`);
  }
};

/** 读取文件长度 */
const readFileLength = (node: BencodeNode | undefined): number => {
  // 长度必须是合法非负整数
  if (!node || node.kind !== 'int' || node.intValue === undefined) {
    throw new Error('种子文件长度非法');
  }
  if (node.intValue < 0 || !Number.isSafeInteger(node.intValue)) {
    throw new Error('种子文件长度非法');
  }
  return node.intValue;
};

/** 解析多文件列表 */
const parseMultiFiles = (buffer: Buffer, name: string, list: BencodeNode[]): TorrentFileDetail[] => {
  // 空文件列表直接拒绝
  if (list.length === 0) {
    throw new Error('种子不包含任何文件');
  }
  return list.map((item, index) => {
    // 文件条目必须是字典
    if (item.kind !== 'dict' || !item.dict) {
      throw new Error('种子文件条目格式错误');
    }
    // 读取并校验路径组件，优先使用 UTF-8 字段
    const pathNode =
      item.dict.get('path.utf-8') ?? item.dict.get('path');
    if (!pathNode || pathNode.kind !== 'list' || !pathNode.list?.length) {
      throw new Error('种子文件路径缺失');
    }
    const pathComponents = pathNode.list.map((part) => {
      const text = readStringNode(buffer, part);
      assertPathComponent(text, '种子文件路径');
      return text;
    });
    // 第一段必须等于任务名称且至少包含文件名
    if (pathComponents[0] !== name || pathComponents.length < 2) {
      throw new Error('种子文件路径与任务名称不一致');
    }
    // 解析填充标记
    const attr = readStringNode(buffer, item.dict.get('attr'));
    return {
      index,
      pathComponents,
      pathInsideRoot: join(...pathComponents.slice(1)),
      length: readFileLength(item.dict.get('length')),
      padding: attr.includes('p'),
    };
  });
};

/** 校验分片数量与总长度一致 */
const assertPieceCount = (pieceLength: number, pieces: Buffer, totalLength: number): void => {
  // pieces 必须由完整 20 字节哈希组成
  if (!pieceLength || pieces.length % 20 !== 0) {
    throw new Error('种子分片信息非法');
  }
  // 总分片数必须与总长度匹配
  const expected = totalLength === 0 ? 0 : Math.ceil(totalLength / pieceLength);
  if (pieces.length / 20 !== expected) {
    throw new Error('种子分片数量与总长度不一致');
  }
};

/** 解析种子元数据明细 */
export const parseTorrentDetail = (buffer: Buffer): TorrentDetail => {
  // 根节点必须是字典
  const root = parseBencodeNode(buffer, 0);
  if (root.kind !== 'dict' || !root.dict) {
    throw new Error('种子根节点必须是字典');
  }
  // info 必须存在且为字典
  const info = root.dict.get('info');
  if (!info || info.kind !== 'dict' || !info.dict) {
    throw new Error('种子缺少 info 信息');
  }
  // 名称优先使用 utf-8 字段
  const name = readStringNode(buffer, info.dict.get('name.utf-8') || info.dict.get('name'));
  if (!name) {
    throw new Error('种子缺少任务名称');
  }
  assertPathComponent(name, '种子任务名称');
  // 读取分片大小与原始分片字节
  const pieceLengthNode = info.dict.get('piece length');
  if (!pieceLengthNode || pieceLengthNode.kind !== 'int' || !pieceLengthNode.intValue) {
    throw new Error('种子分片大小非法');
  }
  const pieceLength = pieceLengthNode.intValue;
  const piecesNode = info.dict.get('pieces');
  if (!piecesNode || piecesNode.kind !== 'string') {
    throw new Error('种子分片信息非法');
  }
  const pieces = Buffer.from(
    buffer.subarray(piecesNode.stringStart ?? piecesNode.start, piecesNode.stringEnd ?? piecesNode.end),
  );
  // 解析单文件或多文件结构
  const filesNode = info.dict.get('files');
  const multiFile = Boolean(filesNode);
  let files: TorrentFileDetail[];
  if (filesNode) {
    if (filesNode.kind !== 'list' || !filesNode.list) {
      throw new Error('种子文件列表格式错误');
    }
    files = parseMultiFiles(buffer, name, filesNode.list);
  } else {
    const length = readFileLength(info.dict.get('length'));
    files = [{ index: 0, pathComponents: [name], pathInsideRoot: null, length, padding: false }];
  }
  // 总长度累加并防止溢出
  const totalLength = files.reduce((sum, file) => sum + file.length, 0);
  if (!Number.isSafeInteger(totalLength)) {
    throw new Error('种子总长度超出范围');
  }
  assertPieceCount(pieceLength, pieces, totalLength);
  // 计算 info 原始字节哈希
  const infoHash = createHash('sha1')
    .update(buffer.subarray(info.start, info.end))
    .digest('hex');
  // 私有标记仅识别 1
  const privateNode = info.dict.get('private');
  return {
    name,
    infoHash,
    pieceLength,
    pieces,
    totalLength,
    multiFile,
    private: privateNode?.kind === 'int' && privateNode.intValue === 1,
    files,
  };
};
