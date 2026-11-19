import {
  DESKTOP_ENTRY_MARKER_KEY,
  DESKTOP_ENTRY_MARKER_VALUE,
  DESKTOP_MIME_TYPES,
  DESKTOP_PROTOCOL_SCHEMES,
} from './constants';

/** 桌面入口生成参数 */
export interface DesktopEntryInput {
  /** 可执行文件路径 */
  execPath: string;
  /** 图标路径 */
  iconPath: string;
}

/**
 * 转义 .desktop Exec 参数
 * 同时处理字段代码百分号与控制字符
 * @param value 原始参数
 * @returns 转义后的参数
 */
export const escapeDesktopExecArg = (value: string): string => {
  if (!value || /[\0\r\n]/.test(value)) {
    throw new Error('桌面入口可执行路径包含非法字符');
  }
  const escaped = value.replace(/[\\"`$]/g, '\\$&').replace(/%/g, '%%');
  return `"${escaped}"`;
};

/**
 * 生成协议 MIME 清单
 * @returns MIME 清单
 */
export const buildDesktopMimeList = (): string =>
  `${DESKTOP_MIME_TYPES.join(';')};`;

/**
 * 生成桌面入口内容
 * @param input 生成参数
 * @returns 桌面入口文本
 */
export const buildDesktopEntryContent = (
  input: DesktopEntryInput,
): string => {
  const exec = escapeDesktopExecArg(input.execPath);
  const icon = input.iconPath.replace(/[\0\r\n]/g, '');
  return [
    '[Desktop Entry]',
    'Type=Application',
    'Name=Yuna',
    'Comment=Yuna download center',
    `Exec=${exec} %U`,
    `TryExec=${exec}`,
    `Icon=${icon}`,
    'Terminal=false',
    'Categories=Network;FileTransfer;',
    `MimeType=${buildDesktopMimeList()}`,
    'StartupNotify=true',
    'StartupWMClass=Yuna',
    'Actions=NewDownload;',
    `${DESKTOP_ENTRY_MARKER_KEY}=${DESKTOP_ENTRY_MARKER_VALUE}`,
    '',
    '[Desktop Action NewDownload]',
    'Name=New download',
    `Exec=${exec} "yuna://downloads"`,
    '',
  ].join('\n');
};

/**
 * 判断桌面入口是否由本项目托管
 * @param content 桌面入口文本
 * @returns 是否托管
 */
export const isManagedDesktopEntry = (content: string | null): boolean => {
  if (!content) {
    return false;
  }
  return content
    .split(/\r?\n/)
    .some((line) => line.trim() === `${DESKTOP_ENTRY_MARKER_KEY}=${DESKTOP_ENTRY_MARKER_VALUE}`);
};

/**
 * 判断桌面入口是否已声明全部协议
 * @param content 桌面入口文本
 * @returns 是否声明协议
 */
export const hasDesktopProtocolHandler = (
  content: string | null,
): boolean => {
  if (!content) {
    return false;
  }
  const mimeLine = content
    .split(/\r?\n/)
    .find((line) => line.startsWith('MimeType='));
  if (!mimeLine) {
    return false;
  }
  const declared = mimeLine
    .slice('MimeType='.length)
    .split(';')
    .filter(Boolean);
  const required = [
    ...DESKTOP_MIME_TYPES,
    ...DESKTOP_PROTOCOL_SCHEMES.map((scheme) => `x-scheme-handler/${scheme}`),
  ];
  return required.every((item) => declared.includes(item));
};
