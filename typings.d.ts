declare module 'slash2';

// info 支持 Vite ?raw 导入（将文件内容作为字符串导入，用于 .md 提示词文件等）
declare module '*?raw' {
  const content: string;
  export default content;
}
declare module 'react-image-clipper';
declare module 'react-copy-to-clipboard';
declare module 'reqwest';
declare module '*.css';
declare module '*.less';
declare module '*.scss';
declare module '*.sass';
declare module '*.svg';
declare module '*.png';
declare module '*.jpg';
declare module '*.jpeg';
declare module '*.gif';
declare module '*.bmp';
declare module '*.tiff';
declare module 'omit.js';
declare module '.ico';

declare module 'qrcode';
declare module 'ezuikit';
declare module '*.js';

declare module 'swiper';
declare module 'get-windows-shortcut-properties';
declare module 'node-powershell';
declare module 'rc-util/lib/Dom/*';
declare module 'pdf-poppler';
declare module '@motrix/nat-api';
declare module '@motrix/upnp';
declare module 'default-gateway' {
  export interface Gateway {
    gateway: string;
    interface: string;
  }
  export function v4(): Promise<Gateway>;
  export function v6(): Promise<Gateway>;
}
declare module 'chinese-holidays';
declare module 'semver';
declare module '*three.module';
declare module '*OrbitControls';
declare module '*dat.gui.module';
declare module '*EffectComposer';
declare module '*RenderPass';
declare module '*UnrealBloomPass';
declare module '*ShaderPass';
declare module '*CopyShader';
declare module '*stats.module.js';
declare module '*utils/range' {
  export function range(
    start: number,
    end: number,
    step?: number,
    fromRight?: boolean,
  ): number[];
}
declare module '*utils/node';
declare module '*utils/randomRange';
declare module '*utils/Triangle';
declare module '*aria2/Aria2' {
  export class Aria2 {
    constructor(options: Record<string, unknown>);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    call<T = any>(method: string, ...params: unknown[]): Promise<T>;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    multicall<T = any>(calls: unknown[][]): Promise<T>;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    batch<T = any>(calls: unknown[][]): Promise<T>;
    listNotifications(): Promise<string[]>;
    listMethods(): Promise<string[]>;
  }
}
