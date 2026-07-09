'use strict'

/**
 * JSON-RPC错误类
 *
 * 用途：封装JSON-RPC协议规范中的错误对象
 * 规范：遵循JSON-RPC 2.0规范的错误格式
 *
 * 错误结构：
 * - message: 错误描述信息（字符串）
 * - code: 错误代码（整数，JSON-RPC规范定义）
 * - data: 额外的错误数据（可选，任意类型）
 *
 * 常见错误代码：
 * -32700: Parse error（解析错误）
 * -32600: Invalid Request（无效请求）
 * -32601: Method not found（方法未找到）
 * -32602: Invalid params（无效参数）
 * -32603: Internal error（内部错误）
 *
 * 使用方式：
 * throw new JSONRPCError({ message: 'Method not found', code: -32601 })
 *
 * 继承：扩展原生Error类，保持堆栈跟踪
 */

/**
 * JSON-RPC错误构造函数
 * @param {Object} error - 错误对象
 * @param {string} error.message - 错误描述信息
 * @param {number} error.code - JSON-RPC错误代码
 * @param {any} [error.data] - 可选的额外错误数据
 */
export class JSONRPCError extends Error {
  constructor({ message, code, data }) {
    // 调用父类构造函数设置错误消息
    super(message)

    /**
     * JSON-RPC错误代码
     * @type {number}
     */
    this.code = code

    /**
     * 额外的错误数据
     * @type {any}
     */
    if (data) this.data = data

    /**
     * 错误名称，用于类型识别
     * @type {string}
     */
    this.name = this.constructor.name
  }
}
