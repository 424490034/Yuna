/** 扩展商店入口 */
export interface ExtensionStoreLink {
  /** 商店标识 */
  id: 'chrome' | 'edge' | 'firefox';
  /** 展示名称 */
  label: string;
  /** 商店地址 */
  url: string;
  /** 是否已正式上架 */
  published: boolean;
}

/** 浏览器扩展商店入口列表 */
export const EXTENSION_STORES: readonly ExtensionStoreLink[] = [
  {
    id: 'chrome',
    label: 'Chrome Web Store',
    url: 'https://chromewebstore.google.com/search/yuna',
    published: false,
  },
  {
    id: 'edge',
    label: 'Microsoft Edge Add-ons',
    url: 'https://microsoftedge.microsoft.com/addons/search/yuna',
    published: false,
  },
  {
    id: 'firefox',
    label: 'Firefox Add-ons',
    url: 'https://addons.mozilla.org/firefox/search/?q=yuna',
    published: false,
  },
];
