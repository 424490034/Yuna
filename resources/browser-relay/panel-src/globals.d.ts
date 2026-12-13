// info 扩展运行时 chrome 最小声明（扩展内无 @types/chrome）
// info 全局脚本声明文件：不要在此文件加入 import/export，保持全局作用域

/** 最小 chrome 端口 */
interface ChromePort {
  postMessage(message: unknown): void;
  onMessage: { addListener(listener: (message: unknown) => void): void };
  onDisconnect: { addListener(listener: () => void): void };
}

/** 最小 chrome 运行时 */
declare const chrome: {
  runtime: {
    connect(info: { name: string }): ChromePort;
  };
};
