/**
 * DLNA 媒体投屏服务模块
 * 提供 DLNA 设备发现、媒体投屏、播放控制等功能
 * 使用 TypeScript + ES6+ 语法实现
 *
 * @author DLNA Service
 * @version 1.0.0
 */

import * as dgram from 'dgram'; // UDP 数据报模块，用于 SSDP 协议通信
import * as http from 'http'; // HTTP 模块，用于设备描述获取和 SOAP 请求
import * as os from 'os'; // 操作系统模块，用于获取网络接口信息
import { URL } from 'url'; // URL 解析模块
import * as xml2js from 'xml2js'; // XML 解析模块，用于解析设备描述和 SOAP 响应
import { errorLogger } from '../logger';
// default-gateway 为 ESM：在 initGateway 内通过动态 import() 加载以避免 CJS require 报错

// ==================== 类型定义 ====================

/** 设备图标信息 */
export interface DeviceIcon {
  url: string; // 图标 URL
  mimetype: string; // MIME 类型
  width: string; // 宽度
  height: string; // 高度
}

/**
 * DLNA 设备信息接口
 * 包含设备的基本信息和控制端点
 */
export interface DLNADevice {
  name: string; // 设备友好名称
  location: string; // 设备描述文档的 URL 地址
  ip: string; // 设备 IP 地址
  port: number; // 设备端口号
  controlURL: string; // AVTransport 服务控制 URL
  eventSubURL: string; // 事件订阅 URL
  renderingControlURL?: string; // RenderingControl 服务控制 URL（用于音量）
  supportsVolume?: boolean; // 是否支持音量控制
  supportsPlaylist?: boolean; // 是否支持播放列表（原生 Next/Previous/SetNextAVTransportURI）
  modelName?: string; // 设备型号名称
  manufacturer?: string; // 设备制造商
  modelDescription?: string; // 设备型号描述
  icons?: DeviceIcon[]; // 设备图标列表
}

/** DLNA 设备在线检测结果 */
export interface DLNADeviceOnlineStatus {
  online: boolean; // 设备是否在线
  deviceLocation: string; // 检测的设备 location
  matchedDevice?: DLNADevice; // 已发现设备中的匹配项
}

/**
 * 设备描述信息接口
 * 从设备描述文档中解析出的关键信息
 */
export interface DeviceInfo {
  friendlyName: string; // 设备友好名称
  controlURL: string; // AVTransport 服务控制 URL
  eventSubURL: string; // 事件订阅 URL
  renderingControlURL?: string; // RenderingControl 服务控制 URL（用于音量）
  avTransportSCPDURL?: string; // AVTransport 服务的 SCPD 描述 URL
  modelName?: string; // 设备型号名称
  manufacturer?: string; // 设备制造商
  modelDescription?: string; // 设备型号描述
  icons?: DeviceIcon[]; // 设备图标列表
}

/**
 * 媒体投屏选项接口
 * 定义投屏操作所需的参数
 */
export interface CastOptions {
  deviceLocation: string; // 目标设备的 location URL
  mediaUrl: string; // 媒体文件的 URL 地址
  mediaTitle?: string; // 媒体标题（可选）
  subtitlesUrl?: string; // 外挂字幕文件 URL（可选）
}

/**
 * 播放控制选项接口
 * 定义播放控制操作的参数
 */
export interface ControlOptions {
  deviceLocation: string; // 目标设备的 location URL
  action: 'play' | 'pause' | 'stop' | 'seek_forward' | 'seek_backward'; // 控制动作：播放/暂停/停止/快进/快退
}

/**
 * 网络接口信息接口
 * 用于网络接口优先级排序
 */
export interface NetworkInterface {
  name: string; // 网络接口名称
  address: string; // IP 地址
  priority: number; // 优先级权重
}
// 新增类型声明以替换 any

type ServiceEntry = {
  serviceType?: string | string[];
  controlURL?: string | string[];
  eventSubURL?: string | string[];
  SCPDURL?: string | string[];
};

/** 图标条目解析结构 */
type IconEntry = {
  mimetype?: string | string[];
  width?: string | string[];
  height?: string | string[];
  url?: string | string[];
};

interface DeviceNode {
  friendlyName?: string | string[];
  modelName?: string | string[];
  manufacturer?: string | string[];
  modelDescription?: string | string[];
  iconList?: {
    icon?: IconEntry | IconEntry[];
  };
  serviceList?: {
    service?: ServiceEntry | ServiceEntry[];
  };
  deviceList?: {
    device?: DeviceNode | DeviceNode[];
  };
}
interface DeviceDescriptionXML {
  root?: {
    device?: DeviceNode | DeviceNode[];
  };
}
export interface GetTransportInfoResponse {
  CurrentTransportState?: string;
  CurrentTransportStatus?: string;
  CurrentSpeed?: string;
}

export interface GetPositionInfoResponse {
  Track?: string;
  TrackDuration?: string;
  TrackMetaData?: string;
  TrackURI?: string;
  RelTime?: string;
  AbsTime?: string;
  RelCount?: string;
  AbsCount?: string;
}

export interface GetCurrentTransportActionsResponse {
  Actions?: string;
}

/** GENA 事件订阅状态 */
interface EventSubscription {
  sid: string;
  timeout: number;
  timer: NodeJS.Timeout | null;
  listenerUrl: string;
}

/** GENA 事件数据 */
export interface GENAEvent {
  deviceLocation: string;
  serviceId: string;
  properties: Record<string, string>;
}

/** 设备播放状态事件（从 GENA 事件解析） */
export interface TransportStateEvent {
  deviceLocation: string;
  transportState?: string;
  transportStatus?: string;
  currentSpeed?: string;
  relTime?: string;
  trackDuration?: string;
}

/** UPnP SOAP 错误码映射表 */
interface UPnPErrorInfo {
  message: string;
  description: string;
}

const UPNP_ERROR_CODES: Record<number, UPnPErrorInfo> = {
  401: { message: '无效的操作', description: '该服务没有此操作' },
  402: { message: '无效的参数', description: '参数数量或类型不正确' },
  404: { message: '无效的变量', description: '该服务没有此状态变量' },
  501: { message: '操作失败', description: '服务当前状态不允许此操作' },
  701: { message: '转换不可用', description: '不支持从当前状态到目标状态的直接转换' },
  702: { message: '无内容', description: '媒体不包含可播放内容' },
  703: { message: '读取错误', description: '无法读取媒体' },
  704: { message: '格式不支持', description: '当前媒体格式不支持播放' },
  705: { message: '传输锁定', description: '传输被锁定' },
  710: { message: '不支持的搜索模式', description: '设备不支持指定的搜索模式' },
  711: { message: '非法搜索目标', description: '搜索目标无效' },
  714: { message: '非法MIME类型', description: '资源的MIME类型不受支持' },
  716: { message: '资源未找到', description: '无法在网络上找到要播放的资源' },
  717: { message: '不支持播放速度', description: '指定的播放速度不受支持' },
  718: { message: '无效的实例ID', description: '指定的实例ID无效' },
  737: { message: '无DNS服务器', description: 'DNS服务器不可用' },
  738: { message: '域名错误', description: '无法解析域名' },
  739: { message: '服务器错误', description: '资源服务器不可达' },
};

/** 解析 UPnP SOAP 错误响应，提取错误码和描述 */
function parseUPnPError(xmlResponse: string, httpStatus: number, action: string): Error {
  const errorCodeMatch = xmlResponse.match(/<errorCode>(\d+)<\/errorCode>/);
  const errorDescMatch = xmlResponse.match(/<errorDescription>([^<]*)<\/errorDescription>/);

  if (errorCodeMatch) {
    const code = parseInt(errorCodeMatch[1], 10);
    const errorInfo = UPNP_ERROR_CODES[code];
    if (errorInfo) {
      return new Error(`UPnP ${code}: ${errorInfo.message} - ${errorInfo.description}`);
    }
    return new Error(`UPnP ${code}: ${errorDescMatch?.[1] ?? '未知错误'}`);
  }
  return new Error(`SOAP请求失败 (${action}): HTTP ${httpStatus}`);
}

// ==================== DLNA 设备管理类 ====================
/**
 * DLNA 设备管理器
 * 负责设备发现、媒体投屏、播放控制等核心功能
 * 使用单例模式，确保全局唯一实例
 */
export class DLNAManager {
  /** 已发现的 DLNA 设备映射表，以 location 为键 */
  private devices: Map<string, DLNADevice> = new Map();

  /** 服务器本地 IP 地址 */
  private serverIP: string;

  /** GENA 事件订阅映射表，以 deviceLocation 为键 */
  private eventSubscriptions: Map<string, EventSubscription> = new Map();

  /** GENA 事件回调 HTTP 服务器 */
  private eventServer: http.Server | null = null;

  /** GENA 事件服务器端口 */
  private eventServerPort: number = 0;

  /** GENA 事件监听器列表 */
  private eventListeners: Array<(event: TransportStateEvent) => void> = [];

  /** 设备健康检查定时器 */
  private healthCheckTimer: NodeJS.Timeout | null = null;

  /** 设备健康检查间隔（毫秒） */
  private healthCheckIntervalMs: number = 10000;

  // 新增：网关信息缓存
  private gatewayIP: string | null = null;
  private gatewayPrefix: string | null = null;
  private gatewayMask: string | null = null;
  private gatewayInterface: string | null = null;

  /**
   * 构造函数
   * 初始化管理器；网卡探测延迟到首个宏任务（启动关键路径零阻塞）
   */
  constructor() {
    // info 启动去阻塞：os.networkInterfaces（Windows GetAdaptersAddresses）与
    // info default-gateway 同步探测可能阻塞分钟级，若在模块求值期同步调用会卡死
    // info 应用启动（窗口/CDP 全部延迟）。此处先用 localhost 兜底，探测延后执行
    this.serverIP = 'localhost';
    setTimeout(() => {
      try {
        this.serverIP = this.getLocalIP();
      } catch {
        /* 网卡枚举失败保持 localhost 兜底 */
      }
      void this.initGateway();
    }, 0);
  }

  /**
   * 获取本地 IP 地址
   * 自动选择最适合的网络接口 IP 地址
   * 优先级：同网段 > 192.168 > 10/172.16–31 > 公网
   *
   * @returns {string} 选中的本地 IP 地址，失败时返回 'localhost'
   */
  private getLocalIP(): string {
    const interfaces = os.networkInterfaces();
    const candidates: NetworkInterface[] = [];

    for (const name of Object.keys(interfaces)) {
      const networkInterfaces = interfaces[name];
      if (!networkInterfaces) continue;

      for (const interface2 of networkInterfaces) {
        // 跳过内部地址和非IPv4地址
        if (interface2.family === 'IPv4' && !interface2.internal) {
          candidates.push({
            name,
            address: interface2.address,
            priority: this.getPriority(interface2.address),
          });
        }
      }
    }

    // 按优先级排序，选择最合适的IP
    candidates.sort((a, b) => b.priority - a.priority);

    if (candidates.length > 0) {
      return candidates[0].address;
    }

    return 'localhost'; // fallback
  }

  // 新增：异步检测默认网关并缓存同网段信息
  private async initGateway(): Promise<void> {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const defaultGateway = require('default-gateway');
      const res = defaultGateway.v4.sync();
      const gateway: string = res.gateway;
      const intName: string | null = res.interface ?? null;
      if (gateway && gateway.split('.').length === 4) {
        this.gatewayIP = gateway;
        const parts = gateway.split('.');
        this.gatewayPrefix = `${parts[0]}.${parts[1]}.${parts[2]}.`;
        this.gatewayInterface = intName || null;
        // 读取网关接口的子网掩码（如果可用）
        const ifaces = os.networkInterfaces();
        const list = this.gatewayInterface
          ? (ifaces[this.gatewayInterface] ?? [])
          : [];
        const match = list.find((i) => i.family === 'IPv4' && !i.internal);
        this.gatewayMask = match?.netmask || null;
        this.serverIP = this.getLocalIP();
      }
    } catch (_e) {
      /* noop */
    }
  }

  // 新增：IP 同子网判断与辅助
  private ipv4ToLong(ip: string): number {
    const [a, b, c, d] = ip.split('.').map((x) => parseInt(x, 10));
    return ((a << 24) >>> 0) + (b << 16) + (c << 8) + d;
  }
  private isSameSubnet(
    ip: string,
    gateway: string,
    mask?: string | null,
  ): boolean {
    if (!gateway) return false;
    if (mask && mask.split('.').length === 4) {
      const ipNum = this.ipv4ToLong(ip);
      const gwNum = this.ipv4ToLong(gateway);
      const maskNum = this.ipv4ToLong(mask);
      return (ipNum & maskNum) === (gwNum & maskNum);
    }
    // 无掩码时回退前缀判断（常见家庭 /24）
    if (this.gatewayPrefix) return ip.startsWith(this.gatewayPrefix);
    return false;
  }

  /**
   * 根据 IP 地址计算优先级权重
   * 用于选择最适合与 DLNA 设备通信的网络接口
   *
   * @param {string} ip - IP 地址
   * @returns {number} 优先级权重，数值越大优先级越高
   */
  private getPriority(ip: string): number {
    // 最高优先：与默认网关同网段（通常为路由器 LAN）
    if (
      this.gatewayIP &&
      this.isSameSubnet(ip, this.gatewayIP, this.gatewayMask)
    ) {
      return 200;
    }
    // 其次：192.168.x.x 网段
    if (ip.startsWith('192.168.')) {
      return 100;
    }
    // 其次：10.x.x.x / 172.16–31.x.x 私有网段
    if (ip.startsWith('10.')) {
      return 50;
    }
    if (/^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(ip)) {
      return 50;
    }
    // 公网/未知最低
    return 1;
  }

  /**
   * 发现网络中的 DLNA 设备
   * 使用 SSDP (Simple Service Discovery Protocol) 协议进行设备发现
   * 支持多种搜索目标，提高设备发现成功率
   *
   * @returns {Promise<DLNADevice[]>} 发现的 DLNA 设备列表
   */
  async discoverDevices(onDeviceFound?: (device: DLNADevice) => void): Promise<DLNADevice[]> {
    return new Promise((resolve) => {
      const client = dgram.createSocket('udp4');
      const devices: DLNADevice[] = [];
      const processedLocations = new Set<string>();

      // 多种搜索类型，提高发现成功率
      const searchTargets = [
        'urn:schemas-upnp-org:device:MediaRenderer:1',
        'urn:schemas-upnp-org:device:MediaRenderer:2',
        'urn:schemas-upnp-org:service:AVTransport:1',
        'upnp:rootdevice',
        'ssdp:all',
      ];

      client.on('message', async (msg, rinfo) => {
        const response = msg.toString();

        if (response.includes('Location:') || response.includes('LOCATION:')) {
          const locationMatch =
            response.match(/Location:\s*(.+)/i) ||
            response.match(/LOCATION:\s*(.+)/i);
          if (locationMatch) {
            const location = locationMatch[1].trim();

            if (processedLocations.has(location)) {
              return;
            }
            processedLocations.add(location);

            try {
              const deviceInfo = await this.getDeviceDescription(location);
              if (deviceInfo) {
                let supportsVolume = false;
                if (deviceInfo.renderingControlURL) {
                  try {
                    await this.sendRenderingControlSOAPRequest(
                      deviceInfo.renderingControlURL,
                      'GetVolume',
                      { Channel: 'Master' },
                    );
                    supportsVolume = true;
                  } catch (_e) {
                    supportsVolume = false;
                  }
                }

                let supportsPlaylist = false;
                if (deviceInfo.avTransportSCPDURL) {
                  const actions = await this.getSCPDActions(
                    deviceInfo.avTransportSCPDURL,
                  );
                  const hasSetNext = actions.includes('SetNextAVTransportURI');
                  const hasNextPrev =
                    actions.includes('Next') && actions.includes('Previous');
                  supportsPlaylist = hasSetNext || hasNextPrev;
                }

                devices.push({
                  name: deviceInfo.friendlyName || 'Unknown Device',
                  location,
                  ip: rinfo.address,
                  port: rinfo.port,
                  controlURL: deviceInfo.controlURL,
                  eventSubURL: deviceInfo.eventSubURL,
                  renderingControlURL: deviceInfo.renderingControlURL,
                  supportsVolume,
                  supportsPlaylist,
                  modelName: deviceInfo.modelName,
                  manufacturer: deviceInfo.manufacturer,
                  modelDescription: deviceInfo.modelDescription,
                  icons: deviceInfo.icons,
                });
                onDeviceFound?.(devices[devices.length - 1]);
              }
            } catch (_error) {
              // 忽略设备发现过程中的错误
            }
          }
        }
      });

      client.on('error', (_err) => {
        // 忽略SSDP客户端错误
      });

      client.bind(0, this.serverIP, () => {
        try {
          client.setMulticastInterface(this.serverIP);
        } catch (_error) {
          /* noop */
        }
        client.setBroadcast(true);

        searchTargets.forEach((st, index) => {
          setTimeout(() => {
            const ssdpMessage = [
              'M-SEARCH * HTTP/1.1',
              'HOST: 239.255.255.250:1900',
              'MAN: "ssdp:discover"',
              `ST: ${st}`,
              'MX: 5',
              'USER-AGENT: Node.js/DLNA-Client',
              '',
              '',
            ].join('\r\n');

            client.send(ssdpMessage, 1900, '239.255.255.250', (_err) => {
              // 忽略SSDP发送错误
            });
          }, index * 500);
        });
      });

      setTimeout(() => {
        client.close();
        this.devices.clear();
        devices.forEach((device) => {
          this.devices.set(device.location, device);
        });
        resolve(devices);
      }, 20000);
    });
  }

  /**
   * 获取 DLNA 设备的描述信息
   * 通过 HTTP GET 请求获取设备描述文档，解析 XML 获取设备信息
   *
   * @param {string} location - 设备描述文档的 URL 地址
   * @returns {Promise<DeviceInfo | null>} 设备信息对象，失败时返回 null
   */
  private async getDeviceDescription(
    location: string,
  ): Promise<DeviceInfo | null> {
    return new Promise((resolve, reject) => {
      const url = new URL(location);
      const options = {
        hostname: url.hostname,
        port: url.port,
        path: url.pathname + url.search,
        method: 'GET',
        headers: {
          'User-Agent': 'Node.js/DLNA-Client',
        },
      };

      const req = http.request(options, (res) => {
        let data = '';
        res.on('data', (chunk) => (data += chunk));
        res.on('end', () => {
          if (res.statusCode !== 200) {
            reject(new Error(`HTTP错误: ${res.statusCode}`));
            return;
          }

          xml2js.parseString(
            data,
            { explicitArray: false },
            (err: Error | null, raw: unknown) => {
              if (err) {
                reject(err as Error);
                return;
              }

              try {
                const result = raw as DeviceDescriptionXML;
                let deviceNode: DeviceNode;
                const rootNode = result.root ?? (raw as Record<string, unknown>);
                const candidateDevice =
                  (rootNode as DeviceDescriptionXML['root'])?.device ??
                  (rootNode as Record<string, unknown>)?.device;

                if (candidateDevice) {
                  deviceNode = Array.isArray(candidateDevice)
                    ? (candidateDevice[0] as DeviceNode)
                    : (candidateDevice as DeviceNode);
                } else {
                  throw new Error('无效的设备描述XML结构');
                }

                let friendlyName = 'Unknown Device';
                if (deviceNode.friendlyName) {
                  friendlyName = Array.isArray(deviceNode.friendlyName)
                    ? deviceNode.friendlyName[0]
                    : deviceNode.friendlyName;
                }

                // 解析设备型号、制造商、描述信息
                let modelName = '';
                let manufacturer = '';
                let modelDescription = '';
                if (deviceNode.modelName) {
                  modelName = Array.isArray(deviceNode.modelName) ? deviceNode.modelName[0] : deviceNode.modelName;
                }
                if (deviceNode.manufacturer) {
                  manufacturer = Array.isArray(deviceNode.manufacturer) ? deviceNode.manufacturer[0] : deviceNode.manufacturer;
                }
                if (deviceNode.modelDescription) {
                  modelDescription = Array.isArray(deviceNode.modelDescription) ? deviceNode.modelDescription[0] : deviceNode.modelDescription;
                }
                const icons: DeviceIcon[] = [];

                const findServices = (node: DeviceNode | undefined): ServiceEntry[] => {
                  if (!node) {
                    return [];
                  }

                  const services: ServiceEntry[] = [];
                  if (node.serviceList && node.serviceList.service) {
                    const currentServices = Array.isArray(node.serviceList.service)
                      ? (node.serviceList.service as ServiceEntry[])
                      : [node.serviceList.service as ServiceEntry];
                    services.push(...currentServices);
                  }

                  const nestedDevices = node.deviceList?.device;
                  if (nestedDevices) {
                    const deviceArray = Array.isArray(nestedDevices)
                      ? nestedDevices
                      : [nestedDevices];
                    for (const nestedDevice of deviceArray) {
                      services.push(...findServices(nestedDevice));
                    }
                  }

                  return services;
                };

                const services = findServices(deviceNode);
                let controlURL = '';
                let eventSubURL = '';
                let renderingControlURL = '';
                let avTransportSCPDURLValue = '';

                const avTransport = services.find((s: ServiceEntry) => {
                  const serviceType = Array.isArray(s.serviceType)
                    ? s.serviceType[0]
                    : s.serviceType;
                  return !!serviceType && serviceType.includes('AVTransport');
                });

                if (avTransport) {
                  controlURL = Array.isArray(avTransport.controlURL)
                    ? avTransport.controlURL[0]
                    : (avTransport.controlURL ?? '');
                  eventSubURL = Array.isArray(avTransport.eventSubURL)
                    ? avTransport.eventSubURL[0]
                    : (avTransport.eventSubURL ?? '');
                  let scpdURL = Array.isArray(avTransport.SCPDURL)
                    ? avTransport.SCPDURL[0]
                    : (avTransport.SCPDURL ?? '');

                  if (controlURL && !/^https?:\/\//.test(controlURL)) {
                    controlURL = new URL(controlURL, url.origin).toString();
                  }
                  if (eventSubURL && !/^https?:\/\//.test(eventSubURL)) {
                    eventSubURL = new URL(eventSubURL, url.origin).toString();
                  }
                  if (scpdURL && !/^https?:\/\//.test(scpdURL)) {
                    scpdURL = new URL(scpdURL, url.origin).toString();
                  }

                  avTransportSCPDURLValue = scpdURL;
                }

                const renderingControl = services.find((s: ServiceEntry) => {
                  const serviceType = Array.isArray(s.serviceType)
                    ? s.serviceType[0]
                    : s.serviceType;
                  return (
                    !!serviceType && serviceType.includes('RenderingControl')
                  );
                });
                if (renderingControl) {
                  renderingControlURL = Array.isArray(
                    renderingControl.controlURL,
                  )
                    ? renderingControl.controlURL[0]
                    : (renderingControl.controlURL ?? '');
                  if (
                    renderingControlURL &&
                    !/^https?:\/\//.test(renderingControlURL)
                  ) {
                    renderingControlURL = new URL(
                      renderingControlURL,
                      url.origin,
                    ).toString();
                  }
                }

                // 解析设备图标列表
                if (deviceNode.iconList && deviceNode.iconList.icon) {
                  const iconEntries = Array.isArray(deviceNode.iconList.icon) ? deviceNode.iconList.icon : [deviceNode.iconList.icon];
                  for (const icon of iconEntries) {
                    const iconMimetype = Array.isArray(icon.mimetype) ? icon.mimetype[0] : icon.mimetype;
                    const iconWidth = Array.isArray(icon.width) ? icon.width[0] : icon.width;
                    const iconHeight = Array.isArray(icon.height) ? icon.height[0] : icon.height;
                    let iconUrl = Array.isArray(icon.url) ? icon.url[0] : icon.url;
                    if (iconUrl && !/^https?:\/\//.test(iconUrl)) {
                      iconUrl = new URL(iconUrl, url.origin).toString();
                    }
                    if (iconUrl) {
                      icons.push({ url: iconUrl, mimetype: iconMimetype ?? '', width: iconWidth ?? '', height: iconHeight ?? '' });
                    }
                  }
                }

                const deviceInfo: DeviceInfo = {
                  friendlyName,
                  controlURL,
                  eventSubURL,
                  renderingControlURL,
                  avTransportSCPDURL: avTransportSCPDURLValue || undefined,
                  modelName: modelName || undefined,
                  manufacturer: manufacturer || undefined,
                  modelDescription: modelDescription || undefined,
                  icons: icons.length > 0 ? icons : undefined,
                };

                resolve(deviceInfo);
              } catch (error) {
                reject(error as Error);
              }
            },
          );
        });
      });

      req.on('error', (error) => {
        reject(error);
      });

      req.setTimeout(5000, () => {
        req.destroy();
        reject(new Error('请求超时'));
      });

      req.end();
    });
  }

  /**
   * 发送 SOAP 请求到 DLNA 设备
   * 构建标准的 UPnP SOAP 请求，用于控制 AVTransport 服务
   *
   * @param {string} controlURL - AVTransport 服务的控制 URL
   * @param {string} action - SOAP 动作名称（如 Play, Pause, Stop, SetAVTransportURI 等）
   * @param {Record<string, string | number | boolean>} args - SOAP 请求参数，默认为空对象
   * @returns {Promise<string | GetTransportInfoResponse | GetPositionInfoResponse | GetCurrentTransportActionsResponse>} SOAP 响应数据
   */
  private async sendSOAPRequest(
    controlURL: string,
    action: string,
    args: Record<string, string | number | boolean> = {},
  ): Promise<
    | string
    | GetTransportInfoResponse
    | GetPositionInfoResponse
    | GetCurrentTransportActionsResponse
  > {
    return new Promise((resolve, reject) => {
      const url = new URL(controlURL);

      let argsXML = '';
      for (const [key, value] of Object.entries(args)) {
        // 对XML特殊字符进行转义
        const escapedValue = String(value)
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;')
          .replace(/'/g, '&apos;');
        argsXML += `<${key}>${escapedValue}</${key}>`;
      }

      const soapBody = `<?xml version="1.0" encoding="utf-8"?>
<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/">
<s:Body>
<u:${action} xmlns:u="urn:schemas-upnp-org:service:AVTransport:1">
<InstanceID>0</InstanceID>
${argsXML}
</u:${action}>
</s:Body>
</s:Envelope>`;

      const options = {
        hostname: url.hostname,
        port: url.port,
        path: url.pathname,
        method: 'POST',
        headers: {
          'Content-Type': 'text/xml; charset="utf-8"',
          'Content-Length': Buffer.byteLength(soapBody),
          SOAPAction: `"urn:schemas-upnp-org:service:AVTransport:1#${action}"`,
          'User-Agent': 'Node.js/DLNA-Client',
          Connection: 'close',
        },
      };

      const req = http.request(options, (res) => {
        let data = '';
        res.on('data', (chunk) => (data += chunk));
        res.on('end', () => {
          if (res.statusCode === 200 || res.statusCode === 202) {
            // 对于状态查询请求，解析XML响应
            if (
              action === 'GetTransportInfo' ||
              action === 'GetPositionInfo' ||
              action === 'GetCurrentTransportActions'
            ) {
              try {
                xml2js.parseString(
                  data,
                  { explicitArray: false },
                  (err: Error | null, raw: unknown) => {
                    if (err) {
                      errorLogger.warn('XML解析错误:', err);
                      resolve(data);
                    } else {
                      const body = (
                        raw as {
                          ['s:Envelope']: {
                            ['s:Body']: Record<string, unknown>;
                          };
                        }
                      )['s:Envelope']['s:Body'];
                      const responseNode = body[
                        `u:${action}Response`
                      ] as unknown;
                      if (action === 'GetTransportInfo') {
                        resolve(responseNode as GetTransportInfoResponse);
                      } else if (action === 'GetPositionInfo') {
                        resolve(responseNode as GetPositionInfoResponse);
                      } else if (action === 'GetCurrentTransportActions') {
                        resolve(
                          responseNode as GetCurrentTransportActionsResponse,
                        );
                      } else {
                        resolve(data);
                      }
                    }
                  },
                );
              } catch (error) {
                errorLogger.warn('响应解析错误:', error);
                resolve(data);
              }
            } else {
              resolve(data);
            }
          } else {
            const upnpError = parseUPnPError(data, res.statusCode ?? 500, action);
            errorLogger.warn(`SOAP请求失败 (${action}): ${upnpError.message}`);
            reject(upnpError);
          }
        });
      });

      req.on('error', (error) => {
        errorLogger.warn(`SOAP请求错误 (${action}):`, error.message);
        reject(error);
      });

      req.setTimeout(10000, () => {
        errorLogger.warn(`SOAP请求超时 (${action}): ${controlURL}`);
        req.destroy();
        reject(new Error(`SOAP请求超时: ${action}`));
      });

      req.write(soapBody);
      req.end();
    });
  }

  // RenderingControl SOAP 请求：用于设置/获取音量等
  private async sendRenderingControlSOAPRequest(
    controlURL: string,
    action: string,
    args: Record<string, string | number | boolean> = {},
  ): Promise<string> {
    return new Promise((resolve, reject) => {
      const url = new URL(controlURL);

      let argsXML = '';
      for (const [key, value] of Object.entries(args)) {
        const escapedValue = String(value)
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;')
          .replace(/'/g, '&apos;');
        argsXML += `<${key}>${escapedValue}</${key}>`;
      }

      const soapBody = `<?xml version="1.0" encoding="utf-8"?>
<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/">
<s:Body>
<u:${action} xmlns:u="urn:schemas-upnp-org:service:RenderingControl:1">
<InstanceID>0</InstanceID>
${argsXML}
</u:${action}>
</s:Body>
</s:Envelope>`;

      const options = {
        hostname: url.hostname,
        port: url.port,
        path: url.pathname,
        method: 'POST',
        headers: {
          'Content-Type': 'text/xml; charset="utf-8"',
          'Content-Length': Buffer.byteLength(soapBody),
          SOAPAction: `"urn:schemas-upnp-org:service:RenderingControl:1#${action}"`,
          'User-Agent': 'Node.js/DLNA-Client',
          Connection: 'close',
        },
      };

      const req = http.request(options, (res) => {
        let data = '';
        res.on('data', (chunk) => (data += chunk));
        res.on('end', () => {
          if (res.statusCode === 200 || res.statusCode === 202) {
            resolve(data);
          } else {
            const upnpError = parseUPnPError(data, res.statusCode ?? 500, action);
            errorLogger.warn(`RenderingControl SOAP失败 (${action}): ${upnpError.message}`);
            reject(upnpError);
          }
        });
      });

      req.on('error', (error) => {
        errorLogger.warn(
          `RenderingControl SOAP错误 (${action}):`,
          error.message,
        );
        reject(error);
      });

      req.setTimeout(10000, () => {
        errorLogger.warn(
          `RenderingControl SOAP超时 (${action}): ${controlURL}`,
        );
        req.destroy();
        reject(new Error(`SOAP请求超时: ${action}`));
      });

      req.write(soapBody);
      req.end();
    });
  }

  /**
   * 投屏媒体到 DLNA 设备
   * 支持音频和视频文件的投屏播放
   * 自动识别媒体类型并构建相应的 DIDL-Lite 元数据
   *
   * @param {CastOptions} options - 投屏选项
   * @param {string} options.deviceLocation - 目标设备的 location URL
   * @param {string} options.mediaUrl - 媒体文件的 URL 地址
   * @param {string} [options.mediaTitle] - 媒体标题，默认为 'Media'
   * @returns {Promise<{success: boolean, message: string}>} 投屏结果
   */
  async castMedia(
    options: CastOptions,
  ): Promise<{ success: boolean; message: string }> {
    const { deviceLocation, mediaUrl, mediaTitle = 'Media' } = options;

    try {
      const device = this.devices.get(deviceLocation);
      if (!device) {
        errorLogger.warn('设备未找到:', deviceLocation);
        throw new Error('设备未找到');
      }

      try {
        await this.sendSOAPRequest(device.controlURL, 'Stop');
      } catch {
        // 忽略停止播放失败（可能没有正在播放的内容）
      }

      await this.delay(1000);

      const isAudio = /\.(mp3|wav|flac|aac|ogg)$/i.test(mediaUrl);
      const mediaClass = isAudio
        ? 'object.item.audioItem.musicTrack'
        : 'object.item.videoItem';
      const mediaType = isAudio ? '音频' : '视频';
      const contentType = isAudio ? 'audio/mpeg' : 'video/mp4';
      const escapedTitle = this.escapeXML(mediaTitle);
      const escapedUrl = this.escapeXML(mediaUrl);

      // 构建外挂字幕 XML（如提供）
      const subtitlesUrl = options.subtitlesUrl;
      let subtitlesXml = '';
      if (subtitlesUrl) {
        const escapedSubs = this.escapeXML(subtitlesUrl);
        subtitlesXml = `<sec:CaptionInfo sec:type="srt">${escapedSubs}</sec:CaptionInfo><sec:CaptionInfoEx sec:type="srt">${escapedSubs}</sec:CaptionInfoEx><res protocolInfo="http-get:*:text/srt:*">${escapedSubs}</res>`;
      }
      const metaData = `<DIDL-Lite xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/" xmlns:sec="http://www.sec.co.kr/"><item id="1" parentID="0" restricted="1"><dc:title>${escapedTitle}</dc:title><res protocolInfo="http-get:*:${contentType}:DLNA.ORG_OP=01;DLNA.ORG_CI=0;DLNA.ORG_FLAGS=01500000000000000000000000000000">${escapedUrl}</res>${subtitlesXml}<upnp:class>${mediaClass}</upnp:class></item></DIDL-Lite>`;

      await this.sendSOAPRequest(device.controlURL, 'SetAVTransportURI', {
        CurrentURI: mediaUrl,
        CurrentURIMetaData: metaData,
      });

      await this.delay(1000);

      await this.sendSOAPRequest(device.controlURL, 'Play', {
        Speed: '1',
      });

      return { success: true, message: `${mediaType}投屏成功` };
    } catch (error) {
      errorLogger.warn('投屏失败:', (error as Error).message);
      throw error;
    }
  }

  /**
   * 控制 DLNA 设备的播放状态
   * 支持播放、暂停、停止三种基本控制操作
   *
   * @param {ControlOptions} options - 控制选项
   * @param {string} options.deviceLocation - 目标设备的 location URL
   * @param {'play'|'pause'|'stop'} options.action - 控制动作
   * @returns {Promise<{success: boolean, message: string}>} 控制结果
   */
  async controlPlayback(
    options: ControlOptions,
  ): Promise<{ success: boolean; message: string }> {
    const { deviceLocation, action } = options;

    try {
      const device = this.devices.get(deviceLocation);
      if (!device) {
        throw new Error('设备未找到');
      }

      let soapAction = '';
      let args: Record<string, string | number | boolean> = {};

      switch (action) {
        case 'play':
          soapAction = 'Play';
          args = { Speed: '1' };
          break;
        case 'pause':
          soapAction = 'Pause';
          break;
        case 'stop':
          soapAction = 'Stop';
          break;
        case 'seek_forward':
          soapAction = 'Seek';
          args = { Unit: 'REL_TIME', Target: '+00:00:10' };
          break;
        case 'seek_backward':
          soapAction = 'Seek';
          args = { Unit: 'REL_TIME', Target: '-00:00:10' };
          break;
        default:
          throw new Error('不支持的操作');
      }

      await this.sendSOAPRequest(device.controlURL, soapAction, args);
      return { success: true, message: `${action}操作成功` };
    } catch (error) {
      errorLogger.warn('控制失败:', error);
      throw error;
    }
  }

  /**
   * 设置设备音量（使用 RenderingControl 服务）
   * @param {{ deviceLocation: string; volume: number }} options
   */
  async setVolume(options: {
    deviceLocation: string;
    volume: number;
  }): Promise<{ success: boolean; message: string }> {
    const { deviceLocation, volume } = options;
    try {
      const device = this.devices.get(deviceLocation);
      if (!device) throw new Error('设备未找到');
      if (!device.renderingControlURL) throw new Error('设备不支持音量控制');

      const vol = Math.max(0, Math.min(100, Math.floor(volume)));
      await this.sendRenderingControlSOAPRequest(
        device.renderingControlURL,
        'SetVolume',
        {
          Channel: 'Master',
          DesiredVolume: vol,
        },
      );
      return { success: true, message: `音量已设置为 ${vol}` };
    } catch (error) {
      errorLogger.warn('设置音量失败:', error);
      throw error;
    }
  }

  // 获取当前音量（RenderingControl.GetVolume）
  async getVolume(deviceLocation: string): Promise<number> {
    const device = this.devices.get(deviceLocation);
    if (!device) throw new Error('设备未找到');
    if (!device.renderingControlURL) throw new Error('设备不支持音量控制');

    const resp = await this.sendRenderingControlSOAPRequest(
      device.renderingControlURL,
      'GetVolume',
      { Channel: 'Master' },
    );

    if (typeof resp === 'string') {
      const match = resp.match(/<CurrentVolume>(\d+)<\/CurrentVolume>/i);
      if (match) {
        const vol = parseInt(match[1], 10);
        return Math.max(0, Math.min(100, vol));
      }
    }
    return 50;
  }

  // 调整音量（根据方向和步进）
  async adjustVolume(options: {
    deviceLocation: string;
    direction: 'up' | 'down';
    step?: number;
  }): Promise<{ success: boolean; message: string }> {
    const { deviceLocation, direction, step = 10 } = options;
    const current = await this.getVolume(deviceLocation);
    const delta = Math.max(1, Math.min(100, Math.floor(step)));
    const target =
      direction === 'up'
        ? Math.min(100, current + delta)
        : Math.max(0, current - delta);
    await this.setVolume({ deviceLocation, volume: target });
    return {
      success: true,
      message: `${direction === 'up' ? '音量增加' : '音量减少'}到 ${target}`,
    };
  }

  /**
   * 获取 DLNA 设备的播放状态信息
   * 包括传输状态（播放/暂停/停止）和位置信息（当前时间、总时长等）
   *
   * @param {string} deviceLocation - 目标设备的 location URL
   * @returns {Promise<{transportInfo: GetTransportInfoResponse, positionInfo: GetPositionInfoResponse}>} 播放状态信息
   */
  async getPlaybackStatus(deviceLocation: string): Promise<{
    transportInfo: GetTransportInfoResponse;
    positionInfo: GetPositionInfoResponse;
  }> {
    try {
      const device = this.devices.get(deviceLocation);
      if (!device) {
        throw new Error('设备未找到');
      }

      const transportInfo = (await this.sendSOAPRequest(
        device.controlURL,
        'GetTransportInfo',
      )) as GetTransportInfoResponse;

      const positionInfo = (await this.sendSOAPRequest(
        device.controlURL,
        'GetPositionInfo',
      )) as GetPositionInfoResponse;

      return { transportInfo, positionInfo };
    } catch (error) {
      errorLogger.warn('获取状态失败:', error);
      throw error;
    }
  }

  /**
   * 获取已发现的 DLNA 设备列表
   *
   * @returns {DLNADevice[]} 设备列表数组
   */
  getDevices(): DLNADevice[] {
    return Array.from(this.devices.values());
  }

  /** 检查指定 DLNA 设备是否在线 */
  async checkDeviceOnline(deviceLocation: string): Promise<DLNADeviceOnlineStatus> {
    const matchedDevice = this.devices.get(deviceLocation);
    const online = await this.pingDevice(deviceLocation);

    if (!online && matchedDevice) {
      this.devices.delete(deviceLocation);
      this.unsubscribeDeviceEvents(deviceLocation);
    }

    return {
      online,
      deviceLocation,
      matchedDevice: online ? matchedDevice : undefined,
    };
  }

  /**
   * 获取服务器本地 IP 地址
   *
   * @returns {string} 服务器 IP 地址
   */
  getServerIP(): string {
    return this.serverIP;
  }

  /**
   * 运行时能力回退检测：调用 GetCurrentTransportActions 判断是否支持 Next/Previous
   * 若发现支持而设备未标注，则更新设备的 supportsPlaylist 标志。
   *
   * @param {string} deviceLocation - 目标设备的 location URL
   * @returns {Promise<boolean>} 是否检测到播放列表能力
   */
  async ensurePlaylistCapability(deviceLocation: string): Promise<boolean> {
    try {
      const device = this.devices.get(deviceLocation);
      if (!device) return false;

      if (device.supportsPlaylist) return true;

      const resp = await this.sendSOAPRequest(
        device.controlURL,
        'GetCurrentTransportActions',
      );
      let actionsText = '';
      if (typeof resp === 'string') {
        const m = resp.match(/<Actions>([^<]*)<\/Actions>/i);
        if (m) actionsText = m[1];
      } else if (resp && typeof resp === 'object' && 'Actions' in resp) {
        actionsText = String(resp.Actions);
      }

      const actions = actionsText
        .split(',')
        .map((s) => s.trim())
        .filter((s) => s.length > 0);

      const hasPlaylist = actions.some(
        (a) => a.toLowerCase() === 'next' || a.toLowerCase() === 'previous',
      );

      if (hasPlaylist && !device.supportsPlaylist) {
        device.supportsPlaylist = true;
        this.devices.set(deviceLocation, device);
      }

      return hasPlaylist || !!device.supportsPlaylist;
    } catch {
      return false;
    }
  }

  /**
   * 解析 AVTransport 的 SCPD 文档，提取支持的动作名称
   * 用于在设备发现阶段判断是否支持原生播放列表能力
   *
   * @param {string} scpdURL - AVTransport 服务的 SCPD 文档 URL
   * @returns {Promise<string[]>} 支持的动作名称列表
   */
  private async getSCPDActions(scpdURL: string): Promise<string[]> {
    return new Promise((resolve) => {
      try {
        const urlObj = new URL(scpdURL);
        const options = {
          hostname: urlObj.hostname,
          port: urlObj.port,
          path: urlObj.pathname + urlObj.search,
          method: 'GET',
          headers: {
            'User-Agent': 'Node.js/DLNA-Client',
          },
        };

        const req = http.request(options, (res) => {
          let data = '';
          res.on('data', (chunk) => (data += chunk));
          res.on('end', () => {
            if (res.statusCode !== 200) {
              resolve([]);
              return;
            }
            try {
              xml2js.parseString(
                data,
                { explicitArray: false },
                (err: Error | null, raw: unknown) => {
                  if (err) {
                    resolve([]);
                    return;
                  }
                  const actions: string[] = [];
                  const scpd = raw as Record<string, unknown>;
                  const root = (scpd.scpd ||
                    scpd['scpd:scpd'] ||
                    scpd.SCPD ||
                    scpd.root ||
                    scpd) as Record<string, unknown>;
                  const actionNode = (
                    root?.actionList as Record<string, unknown> | undefined
                  )?.action;
                  if (actionNode) {
                    const arr = Array.isArray(actionNode)
                      ? actionNode
                      : [actionNode];
                    for (const a of arr) {
                      const name = Array.isArray(a?.name) ? a.name[0] : a?.name;
                      if (typeof name === 'string' && name.length > 0)
                        actions.push(name);
                    }
                  }
                  resolve(actions);
                },
              );
            } catch {
              resolve([]);
            }
          });
        });
        req.on('error', (_error) => {
          resolve([]);
        });
        req.setTimeout(5000, () => {
          req.destroy();
          resolve([]);
        });
        req.end();
      } catch {
        resolve([]);
      }
    });
  }

  /** 启动 GENA 事件回调 HTTP 服务器 */
  private async startEventServer(): Promise<void> {
    if (this.eventServer) return;

    return new Promise((resolve) => {
      this.eventServer = http.createServer((req, res) => {
        if (req.method === 'NOTIFY' && req.url === '/dlna-event') {
          let body = '';
          req.on('data', (chunk: Buffer) => (body += chunk.toString()));
          req.on('end', () => {
            res.writeHead(200);
            res.end();
            this.handleGENANotify(body);
          });
        } else {
          res.writeHead(404);
          res.end();
        }
      });

      this.eventServer.listen(0, this.serverIP, () => {
        const addr = this.eventServer?.address();
        if (addr && typeof addr === 'object') {
          this.eventServerPort = addr.port;
        }
        resolve();
      });
    });
  }

  /** 处理 GENA NOTIFY 事件通知 */
  private handleGENANotify(xmlBody: string): void {
    try {
      xml2js.parseString(
        xmlBody,
        { explicitArray: false },
        (err: Error | null, raw: unknown) => {
          if (err) return;

          const result = raw as Record<string, unknown>;
          const property = result?.property;
          if (!property) return;

          const properties: Record<string, string> = {};
          const props = Array.isArray(property) ? property : [property];
          for (const prop of props) {
            for (const [key, value] of Object.entries(prop as Record<string, unknown>)) {
              if (key !== '$') {
                properties[key] = String(value ?? '');
              }
            }
          }

          // 通知所有已订阅设备的事件监听器
          for (const [location] of Array.from(this.eventSubscriptions.entries())) {
            const event: TransportStateEvent = {
              deviceLocation: location,
              transportState: properties.LastChange
                ? this.parseLastChange(properties.LastChange, 'TransportState')
                : properties.TransportState,
              transportStatus: properties.TransportStatus,
              currentSpeed: properties.TransportPlaySpeed,
            };

            for (const listener of this.eventListeners) {
              try {
                listener(event);
              } catch { /* 忽略监听器错误 */ }
            }
          }
        },
      );
    } catch { /* 忽略解析错误 */ }
  }

  /** 从 LastChange 事件中解析指定属性值 */
  private parseLastChange(lastChangeXml: string, propertyName: string): string | undefined {
    try {
      let value: string | undefined;
      xml2js.parseString(
        lastChangeXml,
        { explicitArray: false },
        (err: Error | null, raw: unknown) => {
          if (err) return;
          const event = raw as Record<string, unknown>;
          const eventObj = (event?.Event ?? {}) as Record<string, unknown>;
          const instance = eventObj.InstanceID;
          if (!instance) return;
          const instances = Array.isArray(instance) ? instance : [instance];
          for (const inst of instances) {
            const attrs = (inst as Record<string, unknown>)?.[propertyName];
            if (attrs) {
              const attrObj = attrs as Record<string, unknown>;
              value = (attrObj?.$ as Record<string, unknown>)?.val as string | undefined;
            }
          }
        },
      );
      return value;
    } catch {
      return undefined;
    }
  }

  /** 尝试通过 ConnectionManager 获取正确的 InstanceID */
  private async prepareForConnection(controlURL: string, deviceLocation: string): Promise<number> {
    const device = this.devices.get(deviceLocation);
    if (!device) return 0;

    try {
      const result = await this.sendConnectionManagerAction(
        controlURL,
        'PrepareForConnection',
        {
          RemoteProtocolInfo: 'http-get:*:video/mp4:*',
          PeerConnectionManager: '',
          PeerConnectionID: -1,
          Direction: 'Input',
        },
      );

      if (result && typeof result === 'object' && 'AVTransportID' in result) {
        const avTransportId = (result as Record<string, unknown>).AVTransportID;
        if (typeof avTransportId === 'string') {
          return parseInt(avTransportId, 10);
        }
        if (typeof avTransportId === 'number') {
          return avTransportId;
        }
      }
      return 0;
    } catch {
      return 0;
    }
  }

  /** 发送 ConnectionManager 服务的 SOAP 请求 */
  private async sendConnectionManagerAction(
    controlURL: string,
    action: string,
    args: Record<string, string | number | boolean> = {},
  ): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const url = new URL(controlURL);

      let argsXML = '';
      for (const [key, value] of Object.entries(args)) {
        const escapedValue = String(value)
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;')
          .replace(/'/g, '&apos;');
        argsXML += `<${key}>${escapedValue}</${key}>`;
      }

      const soapBody = `<?xml version="1.0" encoding="utf-8"?>
<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/">
<s:Body>
<u:${action} xmlns:u="urn:schemas-upnp-org:service:ConnectionManager:1">
${argsXML}
</u:${action}>
</s:Body>
</s:Envelope>`;

      const options = {
        hostname: url.hostname,
        port: url.port,
        path: url.pathname,
        method: 'POST',
        headers: {
          'Content-Type': 'text/xml; charset="utf-8"',
          'Content-Length': Buffer.byteLength(soapBody),
          SOAPAction: `"urn:schemas-upnp-org:service:ConnectionManager:1#${action}"`,
          'User-Agent': 'Node.js/DLNA-Client',
          Connection: 'close',
        },
      };

      const req = http.request(options, (res) => {
        let data = '';
        res.on('data', (chunk) => (data += chunk));
        res.on('end', () => {
          if (res.statusCode === 200 || res.statusCode === 202) {
            try {
              xml2js.parseString(data, { explicitArray: false }, (err: Error | null, raw: unknown) => {
                if (err) {
                  resolve(null);
                  return;
                }
                const body = (raw as Record<string, Record<string, unknown>>)['s:Envelope']['s:Body'] as Record<string, unknown>;
                const responseNode = body[`u:${action}Response`];
                resolve(responseNode);
              });
            } catch {
              resolve(null);
            }
          } else {
            reject(new Error(`ConnectionManager SOAP失败: HTTP ${res.statusCode}`));
          }
        });
      });

      req.on('error', (error) => reject(error));
      req.setTimeout(5000, () => { req.destroy(); reject(new Error('ConnectionManager请求超时')); });
      req.write(soapBody);
      req.end();
    });
  }

  /** 订阅设备的 AVTransport 事件通知 */
  async subscribeDeviceEvents(deviceLocation: string): Promise<boolean> {
    const device = this.devices.get(deviceLocation);
    if (!device || !device.eventSubURL) return false;

    await this.startEventServer();

    const callbackUrl = `http://${this.serverIP}:${this.eventServerPort}/dlna-event`;

    return new Promise((resolve) => {
      const url = new URL(device.eventSubURL);
      const options = {
        hostname: url.hostname,
        port: url.port,
        path: url.pathname + url.search,
        method: 'SUBSCRIBE',
        headers: {
          CALLBACK: `<${callbackUrl}>`,
          NT: 'upnp:event',
          TIMEOUT: 'Second-1800',
          'User-Agent': 'Node.js/DLNA-Client',
        },
      };

      const req = http.request(options, (res) => {
        let data = '';
        res.on('data', (chunk) => (data += chunk));
        res.on('end', () => {
          if (res.statusCode === 200) {
            const sid = res.headers.sid as string;
            const timeoutHeader = res.headers.timeout as string;
            const timeout = timeoutHeader
              ? parseInt(timeoutHeader.replace('Second-', ''), 10)
              : 1800;

            // 清理旧订阅
            this.unsubscribeDeviceEvents(deviceLocation);

            const subscription: EventSubscription = {
              sid,
              timeout: Math.max(30, timeout),
              timer: null,
              listenerUrl: callbackUrl,
            };

            // 在超时前续订
            const renewMs = (subscription.timeout - 30) * 1000;
            subscription.timer = setInterval(() => {
              void this.renewSubscription(deviceLocation);
            }, renewMs);

            this.eventSubscriptions.set(deviceLocation, subscription);
            resolve(true);
          } else {
            errorLogger.warn(`GENA订阅失败: HTTP ${res.statusCode}`);
            resolve(false);
          }
        });
      });

      req.on('error', (error) => {
        errorLogger.warn('GENA订阅错误:', error.message);
        resolve(false);
      });

      req.setTimeout(5000, () => {
        req.destroy();
        resolve(false);
      });

      req.end();
    });
  }

  /** 续订 GENA 事件订阅 */
  private async renewSubscription(deviceLocation: string): Promise<void> {
    const subscription = this.eventSubscriptions.get(deviceLocation);
    if (!subscription) return;

    const device = this.devices.get(deviceLocation);
    if (!device?.eventSubURL) return;

    return new Promise((resolve) => {
      const url = new URL(device.eventSubURL);
      const options = {
        hostname: url.hostname,
        port: url.port,
        path: url.pathname + url.search,
        method: 'SUBSCRIBE',
        headers: {
          SID: subscription.sid,
          TIMEOUT: 'Second-1800',
        },
      };

      const req = http.request(options, (res) => {
        res.on('data', () => {});
        res.on('end', () => {
          if (res.statusCode !== 200) {
            errorLogger.warn(`GENA续订失败: HTTP ${res.statusCode}`);
          }
          resolve();
        });
      });

      req.on('error', () => resolve());
      req.setTimeout(5000, () => { req.destroy(); resolve(); });
      req.end();
    });
  }

  /** 取消订阅设备事件 */
  unsubscribeDeviceEvents(deviceLocation: string): void {
    const subscription = this.eventSubscriptions.get(deviceLocation);
    if (!subscription) return;

    if (subscription.timer) {
      clearInterval(subscription.timer);
    }

    const device = this.devices.get(deviceLocation);
    if (device?.eventSubURL && subscription.sid) {
      try {
        const url = new URL(device.eventSubURL);
        const options = {
          hostname: url.hostname,
          port: url.port,
          path: url.pathname + url.search,
          method: 'UNSUBSCRIBE',
          headers: { SID: subscription.sid },
        };
        const req = http.request(options, () => {});
        req.setTimeout(3000, () => req.destroy());
        req.end();
      } catch { /* 忽略取消订阅错误 */ }
    }

    this.eventSubscriptions.delete(deviceLocation);
  }

  /** 添加播放状态事件监听器 */
  addTransportStateListener(listener: (event: TransportStateEvent) => void): void {
    this.eventListeners.push(listener);
  }

  /** 移除播放状态事件监听器 */
  removeTransportStateListener(listener: (event: TransportStateEvent) => void): void {
    const idx = this.eventListeners.indexOf(listener);
    if (idx !== -1) this.eventListeners.splice(idx, 1);
  }

  /** 停止所有事件订阅并关闭事件服务器 */
  stopAllEventSubscriptions(): void {
    for (const [location] of Array.from(this.eventSubscriptions.entries())) {
      this.unsubscribeDeviceEvents(location);
    }
    if (this.eventServer) {
      this.eventServer.close();
      this.eventServer = null;
    }
    this.eventListeners = [];
  }

  /** 启动设备健康检查 */
  startHealthCheck(intervalMs?: number): void {
    if (this.healthCheckTimer) return;
    if (intervalMs && intervalMs > 0) {
      this.healthCheckIntervalMs = intervalMs;
    }

    this.healthCheckTimer = setInterval(() => {
      void this.checkDevicesHealth();
    }, this.healthCheckIntervalMs);
  }

  /** 停止设备健康检查 */
  stopHealthCheck(): void {
    if (this.healthCheckTimer) {
      clearInterval(this.healthCheckTimer);
      this.healthCheckTimer = null;
    }
  }

  /** 检查所有已发现设备的健康状态 */
  private async checkDevicesHealth(): Promise<void> {
    const devices = Array.from(this.devices.values());
    for (const device of devices) {
      const isAlive = await this.pingDevice(device.location);
      if (!isAlive) {
        errorLogger.warn(`设备离线: ${device.name} (${device.ip})`);
        this.devices.delete(device.location);
        this.unsubscribeDeviceEvents(device.location);
      }
    }
  }

  /** Ping 设备确认在线 */
  private async pingDevice(location: string): Promise<boolean> {
    return new Promise((resolve) => {
      try {
        const url = new URL(location);
        const options = {
          hostname: url.hostname,
          port: url.port,
          path: url.pathname + url.search,
          method: 'GET',
          headers: { 'User-Agent': 'Node.js/DLNA-Client' },
        };

        const req = http.request(options, (res) => {
          resolve(res.statusCode !== undefined);
        });

        req.on('error', () => resolve(false));
        req.setTimeout(3000, () => {
          req.destroy();
          resolve(false);
        });
        req.end();
      } catch {
        resolve(false);
      }
    });
  }

  /** XML 特殊字符转义 */
  private escapeXML(str: string): string {
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

  /**
   * 异步延迟函数
   * 用于在操作间添加等待时间，提高 DLNA 设备兼容性
   *
   * @param {number} ms - 延迟毫秒数
   * @returns {Promise<void>} 延迟 Promise
   */
  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}

// ==================== 导出模块 ====================

/**
 * DLNA 管理器单例实例
 * 全局唯一的 DLNA 设备管理器实例
 */
export const dlnaManager = new DLNAManager();

// ==================== 便捷函数导出 ====================

/**
 * 发现 DLNA 设备的便捷函数
 * @returns {Promise<DLNADevice[]>} 发现的设备列表
 */
export const discoverDLNADevices = () => dlnaManager.discoverDevices();

/** 增量发现 DLNA 设备的便捷函数，每发现一个设备立即回调 */
export const discoverDLNADevicesIncremental = (onDeviceFound: (device: DLNADevice) => void) =>
  dlnaManager.discoverDevices(onDeviceFound);

/**
 * 媒体投屏的便捷函数
 * @param {CastOptions} options - 投屏选项
 * @returns {Promise<{success: boolean, message: string}>} 投屏结果
 */
export const castMediaToDLNA = (options: CastOptions) =>
  dlnaManager.castMedia(options);

/**
 * 播放控制的便捷函数
 * @param {ControlOptions} options - 控制选项
 * @returns {Promise<{success: boolean, message: string}>} 控制结果
 */
export const controlDLNAPlayback = (options: ControlOptions) =>
  dlnaManager.controlPlayback(options);

/**
 * 获取播放状态的便捷函数
 * @param {string} deviceLocation - 设备 location URL
 * @returns {Promise<{transportInfo: GetTransportInfoResponse | string, positionInfo: GetPositionInfoResponse | string}>} 播放状态信息
 */
export const getDLNAPlaybackStatus = (deviceLocation: string) =>
  dlnaManager.getPlaybackStatus(deviceLocation);

/**
 * 获取设备列表的便捷函数
 * @returns {DLNADevice[]} 设备列表
 */
export const getDLNADevices = () => dlnaManager.getDevices();

/** 检查 DLNA 设备是否在线的便捷函数 */
export const checkDLNADeviceOnline = (deviceLocation: string) =>
  dlnaManager.checkDeviceOnline(deviceLocation);

/**
 * 获取服务器 IP 的便捷函数
 * @returns {string} 服务器 IP 地址
 */
export const getServerIP = () => dlnaManager.getServerIP();

/**
 * 设置设备音量的便捷函数
 * @param {string} deviceLocation - 设备 location URL
 * @param {number} volume - 目标音量（0-100）
 */
export const setDLNAVolume = (deviceLocation: string, volume: number) =>
  dlnaManager.setVolume({ deviceLocation, volume });

/**
 * 获取设备音量的便捷函数
 * @param {string} deviceLocation - 设备 location URL
 * @returns {Promise<number>} 音量
 */
export const getDLNAVolume = (deviceLocation: string) =>
  dlnaManager.getVolume(deviceLocation);

/**
 * 调整设备的便捷函数
 * @param {string} deviceLocation - 设备 location URL
 * @param {number} volume - 目标音量（0-100）
 */
export const adjustDLNAVolume = (
  deviceLocation: string,
  direction: 'up' | 'down',
  step?: number,
) => dlnaManager.adjustVolume({ deviceLocation, direction, step });

/** 订阅 DLNA 设备事件通知的便捷函数 */
export const subscribeDLNADeviceEvents = (deviceLocation: string) =>
  dlnaManager.subscribeDeviceEvents(deviceLocation);

/** 取消订阅 DLNA 设备事件通知的便捷函数 */
export const unsubscribeDLNADeviceEvents = (deviceLocation: string) =>
  dlnaManager.unsubscribeDeviceEvents(deviceLocation);

/** 添加 DLNA 播放状态事件监听器的便捷函数 */
export const addDLNATransportStateListener = (listener: (event: TransportStateEvent) => void) =>
  dlnaManager.addTransportStateListener(listener);

/** 移除 DLNA 播放状态事件监听器的便捷函数 */
export const removeDLNATransportStateListener = (listener: (event: TransportStateEvent) => void) =>
  dlnaManager.removeTransportStateListener(listener);

/** 启动 DLNA 设备健康检查的便捷函数 */
export const startDLNAHealthCheck = (intervalMs?: number) =>
  dlnaManager.startHealthCheck(intervalMs);

/** 停止 DLNA 设备健康检查的便捷函数 */
export const stopDLNAHealthCheck = () =>
  dlnaManager.stopHealthCheck();
