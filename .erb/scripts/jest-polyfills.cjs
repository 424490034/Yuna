/**
 * Jest 全局 polyfill
 *
 * jest-environment-jsdom 不提供部分 Web API（TransformStream、TextDecoder 等），
 * 但 ai 包（v6）的依赖链中 eventsource-parser、@ai-sdk/provider-utils 使用了这些 API。
 * Node.js 18+ 内置这些 API，从 node: 模块引入并挂载到全局。
 */

const { TransformStream, ReadableStream, WritableStream } = require('node:stream/web');
const { TextDecoder, TextEncoder } = require('node:util');

/* 仅为未定义时设置，避免覆盖 jsdom 原生实现 */
if (typeof globalThis.TransformStream === 'undefined') {
  globalThis.TransformStream = TransformStream;
}

if (typeof globalThis.ReadableStream === 'undefined') {
  globalThis.ReadableStream = ReadableStream;
}

if (typeof globalThis.WritableStream === 'undefined') {
  globalThis.WritableStream = WritableStream;
}

if (typeof globalThis.TextDecoder === 'undefined') {
  globalThis.TextDecoder = TextDecoder;
}

if (typeof globalThis.TextEncoder === 'undefined') {
  globalThis.TextEncoder = TextEncoder;
}
