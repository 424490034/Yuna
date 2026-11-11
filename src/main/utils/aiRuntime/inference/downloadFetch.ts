// info 模型文件下载用 fetch 封装
// info 统一经「本地下载代理」解析：设置页开启时走配置代理，关闭时回退环境变量代理链，
// info 无可用代理则直连；绕过规则由代理 fetch 层按请求消费
// info 与 customFetch.ts 的区别：
// info   - customFetch.ts 用于 AI provider HTTP 调用（走 AI SDK FetchFunction）
// info   - downloadFetch 用于 IDE 内部下载（本地模型 / OCR 权重 / ONNX / Filee 转换内核等）

import { resolveDownloadProxyFetch } from '../core/downloadProxyFetch';

/**
 * IDE 内部下载用 fetch
 * 每次请求按当前设置解析代理（设置变更即时生效），未启用代理时直连。
 */
export async function downloadFetch(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  const fetchImpl = await resolveDownloadProxyFetch(globalThis.fetch);
  return fetchImpl(input, init);
}
