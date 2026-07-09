import './index.css';
import 'tailwindcss/tailwind.css';
import dayjs from 'dayjs';
import React from 'react';
import { createRoot } from 'react-dom/client';
import locale from 'antd/lib/locale/zh_CN';
import { XProvider } from '@ant-design/x';
import 'animate.css';
import 'dayjs/locale/zh-cn';
import './setupAxios';
import { DLNAMobileRemotePage } from './src/features/DLNAScreen/pages/mobileRemote';

/** 设置中文日期环境 */
dayjs.locale('zh-cn');

/** 手机遥控器根节点 */
const container = document.getElementById('root') as HTMLElement;

/** 手机遥控器 React 根实例 */
const root = createRoot(container);

root.render(
  <XProvider locale={locale}>
    <DLNAMobileRemotePage />
  </XProvider>,
);
