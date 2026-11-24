/**
 * Jest 全局 polyfill
 *
 * jest-environment-jsdom 不提供部分 Web API（TransformStream、TextDecoder 等），
 * 但 ai 包（v6）的依赖链中 eventsource-parser、@ai-sdk/provider-utils 使用了这些 API。
 * Node.js 18+ 内置这些 API，从 node: 模块引入并挂载到全局。
 */

const { TransformStream, ReadableStream, WritableStream } = require('node:stream/web');
const { TextDecoder, TextEncoder } = require('node:util');
const { setImmediate, clearImmediate } = require('node:timers');
const v8 = require('node:v8');
const { MessageChannel, MessagePort, MessageEvent } = require('node:worker_threads');

/* 仅为未定义时设置，避免覆盖 jsdom 原生实现 */
if (typeof globalThis.MessageChannel === 'undefined') {
  /* 记录 polyfill 创建的通道，供测试收尾显式关闭 */
  const trackedMessageChannels = [];
  // worker_threads 的 MessagePort 会持有事件循环（react-dom/server 模块初始化即建 channel），
  // 不 unref 会让 jest worker 挂起直到强退；unref 后仅保留 API 兼容，不影响消息收发语义
  class UnrefedMessageChannel extends MessageChannel {
    constructor() {
      super();
      trackedMessageChannels.push(this);
      if (typeof this.port1.unref === 'function') {
        this.port1.unref();
        this.port2.unref();
      }
    }
  }
  globalThis.MessageChannel = UnrefedMessageChannel;
  globalThis.MessagePort = MessagePort;
  globalThis.MessageEvent = MessageEvent;
  // 关闭全部测试通道：仅在测试收尾调用，避免 react-dom/server 模块级通道残留
  globalThis.__yunaCloseTestMessageChannels = () => {
    while (trackedMessageChannels.length > 0) {
      const channel = trackedMessageChannels.pop();
      try {
        channel.port1.close();
      } catch {
        /* 已关闭通道忽略 */
      }
      try {
        channel.port2.close();
      } catch {
        /* 已关闭通道忽略 */
      }
    }
  };
}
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

// jest-environment-jsdom 不暴露 Node 全局的 structuredClone，dagre 等库运行时需要它
// node:v8 模块本身不导出 structuredClone，用 serialize/deserialize 等价实现
if (typeof globalThis.structuredClone === 'undefined') {
  globalThis.structuredClone = (value) => v8.deserialize(v8.serialize(value));
}

// info jest-environment-jsdom 不注入 setImmediate/clearImmediate（Node 专属全局），
// info 而主进程代码在 Electron main 中运行会直接使用它们（如 chatRpc 启动队列排空、事件循环让出），
// info 缺失会让主进程模块在测试里 import 期就抛 ReferenceError
if (typeof globalThis.setImmediate === 'undefined') {
  globalThis.setImmediate = setImmediate;
}

if (typeof globalThis.clearImmediate === 'undefined') {
  globalThis.clearImmediate = clearImmediate;
}
