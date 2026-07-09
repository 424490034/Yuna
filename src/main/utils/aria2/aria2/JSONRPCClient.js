'use strict'

import { EventEmitter } from 'node:events'
import _fetch from 'node-fetch'
import _WebSocket from 'ws'
import { JSONRPCError } from './JSONRPCError'

import Deferred from './Deferred'
import promiseEvent from './promiseEvent'

const WebSocket = global.WebSocket || _WebSocket
const fetch = global.fetch ? global.fetch.bind(global) : _fetch

/**
 * JSON-RPC 2.0客户端实现
 *
 * 用途：提供完整的JSON-RPC 2.0协议客户端功能
 * 特性：
 * - 支持WebSocket和HTTP两种传输方式
 * - 自动ID生成和管理
 * - 批量调用支持
 * - 事件驱动架构
 * - 错误处理机制
 *
 * 协议规范：
 * - 遵循JSON-RPC 2.0规范
 * - 支持请求/响应模式
 * - 支持通知（无需响应）
 * - 支持批量调用
 *
 * 使用场景：
 * - 与Aria2 RPC服务器通信
 * - 任何JSON-RPC 2.0兼容服务
 */

export class JSONRPCClient extends EventEmitter {
  /**
   * 构造函数
   * @param {Object} options - 配置选项
   */
  constructor(options) {
    super()

    /**
     * 存储待处理的请求
     * key: 请求ID，value: Deferred对象
     * @type {Object}
     */
    this.deferreds = Object.create(null)

    /**
     * 最后一个使用的请求ID
     * @type {number}
     */
    this.lastId = 0

    // 合并默认配置和用户配置
    Object.assign(this, this.defaultOptions, options)
  }

  /**
   * 生成唯一的请求ID
   * @returns {number} 递增的请求ID
   */
  id() {
    return this.lastId++
  }

  /**
   * 构建完整的URL
   * @param {string} protocol - 协议前缀（'http'或'ws'）
   * @returns {string} 完整的URL字符串
   */
  url(protocol) {
    return (
      protocol +
      (this.secure ? 's' : '') +
      '://' +
      this.host +
      ':' +
      this.port +
      this.path
    )
  }

  /**
   * 通过WebSocket发送消息
   * @param {Object} message - JSON-RPC消息对象
   * @returns {Promise} 发送完成的Promise
   */
  websocket(message) {
    return new Promise((resolve, reject) => {
      const cb = (err) => {
        if (err) reject(err)
        else resolve()
      }
      this.socket.send(JSON.stringify(message), cb)
      // 浏览器WebSocket需要特殊处理
      if (global.WebSocket && this.socket instanceof global.WebSocket) cb()
    })
  }

  /**
   * 通过HTTP发送消息
   * @param {Object} message - JSON-RPC消息对象
   * @returns {Promise} HTTP响应Promise
   */
  async http(message) {
    let response
    try {
      response = await fetch(this.url('http'), {
        method: 'POST',
        body: JSON.stringify(message),
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json'
        }
      })
    } catch (err) {
      this._rejectDeferredsForMessage(message, err)
      this.emit('error', err)
      throw err
    }

    // 异步处理响应，不阻塞发送
    response
      .json()
      .then(this._onmessage)
      .catch((err) => {
        this._rejectDeferredsForMessage(message, err)
        this.emit('error', err)
      })

    return response
  }

  _rejectDeferredsForMessage(message, err) {
    const rejectById = (id) => {
      const deferred = this.deferreds[id]
      if (!deferred) return
      deferred.reject(err)
      delete this.deferreds[id]
    }

    if (Array.isArray(message)) {
      for (const object of message) {
        if (object && object.id !== undefined) rejectById(object.id)
      }
      return
    }

    if (message && message.id !== undefined) rejectById(message.id)
  }

  /**
   * 构建JSON-RPC消息
   * @param {string} method - 方法名
   * @param {Array|Object} params - 参数
   * @returns {Object} 完整的JSON-RPC消息
   */
  _buildMessage(method, params) {
    if (typeof method !== 'string') {
      throw new TypeError(method + ' is not a string')
    }

    const message = {
      method,
      'json-rpc': '2.0',
      id: this.id()
    }

    if (params) Object.assign(message, { params })
    return message
  }

  /**
   * 批量调用多个方法
   * @param {Array} calls - 调用数组，每个元素为[method, params]
   * @returns {Promise[]} Promise数组，对应每个调用
   */
  batch(calls) {
    const message = calls.map(([method, params]) => {
      return this._buildMessage(method, params)
    })

    const promises = message.map(({ id }) => {
      const { promise } = (this.deferreds[id] = new Deferred())
      return promise
    })

    this._send(message).catch((err) => {
      this._rejectDeferredsForMessage(message, err)
      this.emit('error', err)
    })

    return promises
  }

  /**
   * 调用单个方法
   * @param {string} method - 方法名
   * @param {Array|Object} parameters - 参数
   * @returns {Promise} 调用结果的Promise
   */
  call(method, parameters) {
    const message = this._buildMessage(method, parameters)
    const { promise } = (this.deferreds[message.id] = new Deferred())

    this._send(message).catch((err) => {
      this._rejectDeferredsForMessage(message, err)
      this.emit('error', err)
    })

    return promise
  }

  /**
   * 发送消息（自动选择传输方式）
   * @param {Object} message - JSON-RPC消息
   * @returns {Promise} 发送完成的Promise
   */
  async _send(message) {
    this.emit('output', message)

    const { socket } = this
    // 优先使用WebSocket，否则回退到HTTP
    return socket && socket.readyState === 1
      ? this.websocket(message)
      : this.http(message)
  }

  /**
   * 处理响应消息
   * @param {Object} param0 - 响应对象
   * @param {number} param0.id - 请求ID
   * @param {Object} param0.error - 错误信息
   * @param {*} param0.result - 结果数据
   */
  _onresponse({ id, error, result }) {
    const deferred = this.deferreds[id]
    if (!deferred) return
    if (error) deferred.reject(new JSONRPCError(error))
    else deferred.resolve(result)
    delete this.deferreds[id]
  }

  /**
   * 处理请求消息（服务端调用客户端方法）
   * @param {Object} param0 - 请求对象
   * @param {string} param0.method - 方法名
   * @param {Array|Object} param0.params - 参数
   */
  _onrequest({ method, params }) {
    return this.onrequest(method, params)
  }

  /**
   * 处理通知消息（无需响应）
   * @param {Object} param0 - 通知对象
   * @param {string} param0.method - 方法名
   * @param {Array|Object} param0.params - 参数
   */
  _onnotification({ method, params }) {
    this.emit(method, params)
  }

  /**
   * 消息统一处理入口
   * @param {Object|Array} message - 单个消息或消息数组（批量）
   */
  _onmessage = (message) => {
    this.emit('input', message)

    if (Array.isArray(message)) {
      // 批量响应处理
      for (const object of message) {
        this._onobject(object)
      }
    } else {
      // 单个消息处理
      this._onobject(message)
    }
  }

  /**
   * 处理单个消息对象
   * @param {Object} message - JSON-RPC消息
   */
  _onobject(message) {
    if (message.method === undefined) this._onresponse(message)
    else if (message.id === undefined) this._onnotification(message)
    else this._onrequest(message)
  }

  /**
   * 建立WebSocket连接
   * @returns {Promise} 连接成功的Promise
   */
  async open() {
    const socket = (this.socket = new WebSocket(this.url('ws')))

    // WebSocket事件处理
    socket.onclose = (...args) => {
      this.emit('close', ...args)
    }
    socket.onmessage = (event) => {
      let message
      try {
        message = JSON.parse(event.data)
      } catch (err) {
        this.emit('error', err)
        return
      }
      this._onmessage(message)
    }
    socket.onopen = (...args) => {
      this.emit('open', ...args)
    }
    socket.onerror = (...args) => {
      this.emit('error', ...args)
    }

    return promiseEvent(this, 'open')
  }

  /**
   * 关闭WebSocket连接
   * @returns {Promise} 连接关闭的Promise
   */
  async close() {
    const { socket } = this
    socket.close()
    return promiseEvent(this, 'close')
  }

  /**
   * 默认配置选项
   * 支持环境检测，优先使用全局对象
   */
  defaultOptions = {
    secure: false,        // 是否使用HTTPS/WSS
    host: 'localhost',    // 服务器地址
    port: 80,            // 服务器端口
    secret: '',          // 认证密钥
    path: '/jsonrpc',    // RPC路径
    fetch,              // HTTP客户端
    WebSocket           // WebSocket客户端
  }
}
