/**
 * 暂时隐藏的功能入口。
 *
 * 只影响界面：后端代码、接口、数据和配置都保留，改回 true 即可恢复，
 * 不需要重新移植。隐藏的原因见每项的注释。
 */

/**
 * Mac 相关能力：云电脑（Instabox 远程 Mac）和「你的 Mac」派任务
 * （桌面 App 连着服务器当执行机，use_mac / Mac 批准卡片 / 电脑面板的机器列表）。
 *
 * Windows 桌面端没有可当执行机的 Mac，也没有接 Instabox 的 Key，入口先不对外露出。
 */
export const MAC_FEATURES_ENABLED = false
