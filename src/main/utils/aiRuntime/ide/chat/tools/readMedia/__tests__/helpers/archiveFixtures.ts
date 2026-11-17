/**
 * archiveFixtures — 测试用 asar / ISO9660 归档构造器。
 *
 * 只生成最小可解析结构，用于验证成员索引与读取路径。
 */

/** asar 成员输入 */
export interface AsarFixtureMember {
  /** 成员相对路径 */
  name: string;
  /** 成员内容 */
  content: Buffer;
}

/** asar 目录节点 */
interface AsarDirectoryNode {
  files: Record<string, AsarNode>;
}

/** asar 文件节点 */
interface AsarFileNode {
  size: number;
  offset: string;
}

/** asar 节点 */
type AsarNode = AsarDirectoryNode | AsarFileNode;

/** 写入 32 位小端 */
function writeUInt32LE(buffer: Buffer, value: number, offset: number): void {
  buffer.writeUInt32LE(value, offset);
}

/** 构造最小 asar 归档 */
export function buildAsarFixture(members: readonly AsarFixtureMember[]): Buffer {
  const root: AsarDirectoryNode = { files: {} };
  let payloadSize = 0;
  for (const member of members) {
    const parts = member.name.split('/');
    let directory = root;
    for (const part of parts.slice(0, -1)) {
      const existing = directory.files[part];
      if (!existing || !('files' in existing)) {
        directory.files[part] = { files: {} };
      }
      directory = directory.files[part] as AsarDirectoryNode;
    }
    const name = parts[parts.length - 1];
    directory.files[name] = { size: member.content.length, offset: String(payloadSize) };
    payloadSize += member.content.length;
  }
  const json = Buffer.from(JSON.stringify(root), 'utf8');
  const paddedJsonSize = json.length + ((4 - (json.length % 4)) % 4);
  const innerPayloadSize = 4 + paddedJsonSize;
  const headerSize = 8 + innerPayloadSize - 4;
  const dataOffset = 8 + headerSize;
  const output = Buffer.alloc(dataOffset + payloadSize);
  writeUInt32LE(output, 4, 0);
  writeUInt32LE(output, headerSize, 4);
  writeUInt32LE(output, innerPayloadSize, 8);
  writeUInt32LE(output, json.length, 12);
  json.copy(output, 16);
  let cursor = dataOffset;
  for (const member of members) {
    member.content.copy(output, cursor);
    cursor += member.content.length;
  }
  return output;
}

/** ISO 目录项参数 */
interface IsoRecordInput {
  /** 项名（不含版本后缀） */
  name: string;
  /** 数据扇区号 */
  extent: number;
  /** 数据字节数 */
  size: number;
  /** 是否目录 */
  directory?: boolean;
  /** 原始标识字节（`.`/`..` 用单字节） */
  rawIdentifier?: Buffer;
}

/** 写入双端序 32 位字段 */
function writeBothEndian32(buffer: Buffer, value: number, offset: number): void {
  buffer.writeUInt32LE(value, offset);
  buffer.writeUInt32BE(value, offset + 4);
}

/** 写入双端序 16 位字段 */
function writeBothEndian16(buffer: Buffer, value: number, offset: number): void {
  buffer.writeUInt16LE(value, offset);
  buffer.writeUInt16BE(value, offset + 2);
}

/** 构造 ISO 目录记录 */
function buildIsoRecord(input: IsoRecordInput): Buffer {
  const identifier = input.rawIdentifier ?? Buffer.from(`${input.name};1`, 'utf8');
  const padding = identifier.length % 2 === 0 ? 1 : 0;
  const length = 33 + identifier.length + padding;
  const record = Buffer.alloc(length);
  record[0] = length;
  writeBothEndian32(record, input.extent, 2);
  writeBothEndian32(record, input.size, 10);
  record[18] = 126;
  record[19] = 1;
  record[20] = 1;
  record[25] = input.directory ? 2 : 0;
  writeBothEndian16(record, 1, 28);
  record[32] = identifier.length;
  identifier.copy(record, 33);
  return record;
}

/** ISO 文件输入 */
export interface IsoFixtureFile {
  /** 文件名 */
  name: string;
  /** 文件内容 */
  content: Buffer;
}

/**
 * 构造最小 ISO9660 镜像：根目录 + 单层文件。
 * 扇区布局：16 PVD、17 终止符、20 根目录、21 起文件数据。
 */
export function buildIsoFixture(files: readonly IsoFixtureFile[]): Buffer {
  const sector = 2048;
  const rootSector = 20;
  const firstFileSector = 21;
  const totalSectors = firstFileSector + files.length;
  const image = Buffer.alloc(totalSectors * sector);

  const rootRecords: Buffer[] = [
    buildIsoRecord({ name: '', extent: rootSector, size: sector, directory: true, rawIdentifier: Buffer.from([0]) }),
    buildIsoRecord({ name: '', extent: rootSector, size: sector, directory: true, rawIdentifier: Buffer.from([1]) }),
  ];
  files.forEach((file, index) => {
    rootRecords.push(
      buildIsoRecord({
        name: file.name,
        extent: firstFileSector + index,
        size: file.content.length,
      }),
    );
  });
  let directoryOffset = rootSector * sector;
  for (const record of rootRecords) {
    record.copy(image, directoryOffset);
    directoryOffset += record.length;
  }

  files.forEach((file, index) => {
    file.content.copy(image, (firstFileSector + index) * sector);
  });

  const pvd = 16 * sector;
  image[pvd] = 1;
  image.write('CD001', pvd + 1, 'ascii');
  image[pvd + 6] = 1;
  writeBothEndian32(image, totalSectors, pvd + 80);
  writeBothEndian16(image, 1, pvd + 120);
  writeBothEndian16(image, 1, pvd + 124);
  writeBothEndian16(image, sector, pvd + 128);
  writeBothEndian32(image, 0, pvd + 132);
  buildIsoRecord({
    name: '',
    extent: rootSector,
    size: sector,
    directory: true,
    rawIdentifier: Buffer.from([0]),
  }).copy(image, pvd + 156);

  const terminator = 17 * sector;
  image[terminator] = 255;
  image.write('CD001', terminator + 1, 'ascii');
  image[terminator + 6] = 1;
  return image;
}
