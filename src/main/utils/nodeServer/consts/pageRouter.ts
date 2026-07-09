// info 页面路由地址
export enum PageNodeServerUrl {
  // info DLNA 手机遥控器页面
  DLNARemote = '/dlna-remote',
  // info 综合管理对外访问页面（免鉴权）
  Manage = '/manage',
}

// info 综合管理 API 路由地址
export enum ManageApiUrl {
  // info 安全 API 子集前缀
  Base = '/manage-api',
  // info 本地文件代理（file:// 转 HTTP）
  LocalResource = '/manage-api/local-resource',
  // info 默认壁纸图片
  DefaultWallpaper = '/manage-api/default-wallpaper',
}
