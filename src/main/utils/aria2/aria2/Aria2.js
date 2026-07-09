'use strict'

import { JSONRPCClient } from './JSONRPCClient'
import { ENGINE_RPC_PORT } from '../shared/constants'

/**
 * Aria2 RPC客户端类
 * 继承自JSONRPCClient，为Aria2下载引擎提供完整的JSON-RPC API封装
 * 处理方法名前缀、密钥认证、批量调用等Aria2特定功能
 */
export class Aria2 extends JSONRPCClient {
  /**
   * 为方法名添加Aria2前缀
   * Aria2的所有RPC方法都需要以'aria2.'开头，除非是系统方法
   * @param {string} str - 原始方法名
   * @returns {string} - 添加前缀后的方法名
   */
  prefix(str) {
    if (!str.startsWith('system.') && !str.startsWith('aria2.')) {
      str = 'aria2.' + str
    }
    return str
  }

  /**
   * 移除方法名的Aria2前缀
   * 用于从完整方法名中提取简化的方法名
   * @param {string} str - 完整方法名
   * @returns {string} - 移除前缀后的方法名
   */
  unprefix(str) {
    const suffix = str.split('aria2.')[1]
    return suffix || str
  }

  /**
   * 添加RPC密钥认证参数
   * 如果配置了密钥，在参数列表开头添加token认证
   * @param {Array} parameters - 原始参数列表
   * @returns {Array} - 添加密钥后的参数列表
   */
  addSecret(parameters) {
    let params = this.secret ? ['token:' + this.secret] : []
    if (Array.isArray(parameters)) {
      params = params.concat(parameters)
    }
    return params
  }

  /**
   * 处理通知消息
   * 重写父类方法，处理Aria2发送的通知事件
   * @param {Object} notification - 通知对象，包含method和params
   * @returns {Object} - 处理后的通知
   */
  _onnotification(notification) {
    const { method, params } = notification
    const event = this.unprefix(method)
    if (event !== method) this.emit(event, params)
    return super._onnotification(notification)
  }

  /**
   * 调用Aria2 RPC方法
   * 自动添加方法前缀和密钥认证
   * @param {string} method - 方法名
   * @param {...any} params - 方法参数
   * @returns {Promise} - RPC调用结果
   */
  async call(method, ...params) {
    return super.call(this.prefix(method), this.addSecret(params))
  }

  /**
   * 批量调用多个Aria2方法
   * 使用system.multicall进行批量调用，提高性能
   * @param {Array} calls - 调用数组，每个元素为[method, ...params]
   * @returns {Promise} - 批量调用结果
   */
  async multicall(calls) {
    const multi = [
      calls.map(([method, ...params]) => {
        return { methodName: this.prefix(method), params: this.addSecret(params) }
      })
    ]
    return super.call('system.multicall', multi)
  }

  /**
   * 批量调用多个Aria2方法（使用batch模式）
   * 与multicall不同，这是标准的JSON-RPC批量调用
   * @param {Array} calls - 调用数组，每个元素为[method, ...params]
   * @returns {Promise} - 批量调用结果数组
   */
  async batch(calls) {
    return super.batch(
      calls.map(([method, ...params]) => [
        this.prefix(method),
        this.addSecret(params)
      ])
    )
  }

  /**
   * 获取Aria2支持的所有通知事件
   * 返回去除了前缀的事件名列表
   * @returns {Promise<Array>} - 支持的通知事件列表
   */
  async listNotifications() {
    const events = await this.call('system.listNotifications')
    return events.map((event) => this.unprefix(event))
  }

  /**
   * 获取Aria2支持的所有RPC方法
   * 返回去除了前缀的方法名列表
   * @returns {Promise<Array>} - 支持的RPC方法列表
   */
  async listMethods() {
    const methods = await this.call('system.listMethods')
    return methods.map((method) => this.unprefix(method))
  }

  /**
   * 默认配置选项
   * 继承自JSONRPCClient的默认配置，并添加Aria2特定配置
   * 包括连接地址、端口、密钥等默认设置
   */
  defaultOptions = Object.assign({}, JSONRPCClient.defaultOptions, {
    secure: false,        // 默认不使用HTTPS
    host: 'localhost',    // 默认连接本地
    port: ENGINE_RPC_PORT, // Aria2 RPC端口 - 根据环境自动选择
    secret: '',           // 默认无密钥
    path: '/jsonrpc'      // RPC路径
  })
}
