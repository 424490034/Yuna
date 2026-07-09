import { RuleObject } from 'antd/lib/form';
import { ReactNode } from 'react';

export type ResponseError = {
  code: string;
  message: string;
};

export type Validator = NonNullable<RuleObject['validator']>;

export type ImageSource = {
  objectKey: string;
  thumbnail: string;
  origin: string;
};

export type AttachmentFileRequest = {
  objectKey?: string;
  fileName: string;
  contentType?: string;
  contentLength?: number;
};

export type AttachmentSource = Required<AttachmentFileRequest> & {
  url: string;
};

export type TabOption<T> = {
  label: string;
  value: T;
  tooltip?: string;
};

export type RadioOption<T> = {
  label: string;
  value: T;
  disabled?: boolean;
  icon?: ReactNode;
};

export type DateRange = [string, string];

export type PackageJson = {
  name: string;
  version: string;
  description?: string;
  main?: string;
  scripts?: { [key: string]: string };
  dependencies?: { [name: string]: string };
  devDependencies?: { [name: string]: string };
  peerDependencies?: { [name: string]: string };
  author?: string;
  license?: string;
};

// desc 自定义指令类型
export type CustomOrder = {
  name: string; // desc 指令对应名称
  value: string; // desc 指令对应执行内容
};

export type CustomOrders = CustomOrder[];
