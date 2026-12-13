// info gifenc 类型声明（该包未自带 types）；本文件不含顶层 import/export，保持全局环境声明

declare module 'gifenc' {
  /** gifenc 编码器 */
  interface GifencEncoder {
    writeFrame(
      index: Uint8Array,
      width: number,
      height: number,
      options?: Record<string, unknown>,
    ): void;
    finish(): void;
    bytes(): Uint8Array;
    reset(): void;
  }

  export function GIFEncoder(options?: Record<string, unknown>): GifencEncoder;
  export function quantize(
    rgba: Uint8ClampedArray | Uint8Array,
    maxColors: number,
    options?: Record<string, unknown>,
  ): number[][];
  export function applyPalette(
    rgba: Uint8ClampedArray | Uint8Array,
    palette: number[][],
    format?: string,
  ): Uint8Array;
}
