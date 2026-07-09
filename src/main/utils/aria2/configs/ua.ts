// ==================== 用户代理字符串常量 ====================

/** Aria2默认用户代理字符串 */
export const ARIA2_UA = 'aria2/1.36.0'

/** Transmission BT客户端用户代理字符串 */
export const TRANSMISSION_UA = 'Transmission/3.00'

/** Chrome浏览器用户代理字符串 */
export const CHROME_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/111.0.0.0 Safari/537.36'

/** 百度网盘客户端用户代理字符串 */
export const DU_UA = 'netdisk;6.0.0.12;PC;PC-Windows;10.0.16299;WindowsBaiduYunGuanJia'

/**
 * 用户代理字符串映射表
 * 提供不同客户端的用户代理字符串，用于模拟不同的下载客户端
 */
export default {
  aria2: ARIA2_UA, // Aria2客户端
  transmission: TRANSMISSION_UA, // Transmission客户端
  chrome: CHROME_UA, // Chrome浏览器
  du: DU_UA // 百度网盘客户端
}
