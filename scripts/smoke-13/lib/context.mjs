// 13 步升级冒烟：步骤上下文类型（仅 JSDoc 使用）
/**
 * @typedef {Object} SmokeContext
 * @property {object} runtime 运行态（cdp/launcher/ready/ports）
 * @property {object} rpc RPC 客户端
 * @property {object} fixture 夹具工作区信息
 * @property {number} servePort nodeServer 端口
 * @property {{dev: number, cdp: number, inspect: number}} ports 端口组
 * @property {string} modelId Mock 模型 id
 * @property {string} threadId 当前线程 id
 * @property {string} outDir 证据目录
 * @property {() => Promise<object>} reconnectCdp 重连 CDP
 * @property {(prompt: string, options?: object) => Promise<{text: string, messages: unknown[], samples: number[]}>} send 发送并等待回复
 */
export {};
