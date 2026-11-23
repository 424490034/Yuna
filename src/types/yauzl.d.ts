/**
 * yauzl 类型声明
 * yauzl 是 ZIP 文件解析库，用于 MCP 包导入功能
 * 仅声明本项目使用的 API 子集
 */
declare module 'yauzl' {
  import { Readable } from 'stream';

  export interface Entry {
    fileName: string;
    compressedSize: number;
    uncompressedSize: number;
    extraFields: Array<{ id: number; data: Buffer }>;
    comment: string;
    fileComment: string;
    lastModDate: number;
    lastModTime: number;
    externalFileAttributes: number;
    versionMadeBy: number;
    versionNeededToExtract: number;
    internalFileAttributes: number;
    generalPurposeBitFlag: number;
    crc32: number;
    compressionMethod: number;
    getLastMod(): Date;
  }

  export interface ZipFile {
    readEntry(): void;
    close(): void;
    openReadStream(entry: Entry, callback: (err: Error | null, readStream: Readable) => void): void;
    on(event: 'entry', handler: (entry: Entry) => void): void;
    on(event: 'end', handler: () => void): void;
    on(event: 'error', handler: (error: Error) => void): void;
    on(event: string, handler: (...args: unknown[]) => void): void;
  }

  export interface Options {
    lazyEntries?: boolean;
    decodeStrings?: boolean;
    validateEntrySizes?: boolean;
    strictFileNames?: boolean;
  }

  export function fromBuffer(buffer: Buffer, options: Options, callback: (err: Error | null, zipfile?: ZipFile) => void): void;
  export function open(path: string, options: Options, callback: (err: Error | null, zipfile?: ZipFile) => void): void;
}