// 远程扩展安全桥的协议标识与独立标签集合
// 所有标签只属于本仓库协议，不与其他实现共享命名空间

/** 协议标识，写入身份串与信封 AAD，用于跨协议域分离 */
export const PROTOCOL_ID = 'yuna-bridge.v1';

/** 当前协议版本号 */
export const PROTOCOL_VERSION = 1;

/** 客户端身份标签 */
export const LABEL_A_ID = 'YBP1/A/v1';

/** 服务端身份标签 */
export const LABEL_B_ID = 'YBP1/B/v1';

/** 服务端角色名 */
export const B_ID_ROLE = 'yuna-bridge';

/** 配对码派生盐标签 */
export const LABEL_W_SALT = 'YBP1/w/v1';

/** 重连记录标签 */
export const LABEL_RECONNECT = 'YBP1/reconnect/v1';

/** 客户端重连 MAC 标签 */
export const MAC_CLIENT_LABEL = 'YBP1-R/c';

/** 服务端重连 MAC 标签 */
export const MAC_SERVER_LABEL = 'YBP1-R/s';

/** 重连流量密钥客户端到服务端信息串 */
export const TRAFFIC_INFO_C2S = 'YBP1-traffic-c2s';

/** 重连流量密钥服务端到客户端信息串 */
export const TRAFFIC_INFO_S2C = 'YBP1-traffic-s2c';

/** 配对流量密钥盐 */
export const PAIR_TRAFFIC_SALT = 'YBP1/pair/v1';

/** 配对流量密钥客户端到服务端信息串 */
export const PAIR_TRAFFIC_INFO_C2S = 'YBP1-pair-traffic-c2s';

/** 配对流量密钥服务端到客户端信息串 */
export const PAIR_TRAFFIC_INFO_S2C = 'YBP1-pair-traffic-s2c';

/** 确认密钥派生信息串前缀 */
export const CONFIRMATION_KEYS_LABEL = 'ConfirmationKeys';

/** 信封 AEAD 附加数据标签 */
export const ENVELOPE_AAD_LABEL = 'YBP1/env/v1';
