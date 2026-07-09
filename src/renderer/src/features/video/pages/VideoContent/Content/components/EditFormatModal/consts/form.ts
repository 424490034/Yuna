import { FormatVideoSelectType } from '../../../../../../../../consts/video';

export enum EditFormatFormName {
  Name = 'name',
  FilePath = 'filePath',
  Rename = 'rename',
  FormatType = 'formatType',
  ExportPath = 'exportPath',
}

export const EditFormatFormLabel = {
  [EditFormatFormName.Name]: '文件名称',
  [EditFormatFormName.FilePath]: '源文件路径',
  [EditFormatFormName.Rename]: '重命名',
  [EditFormatFormName.FormatType]: '导出格式',
  [EditFormatFormName.ExportPath]: '导出文件夹',
};

export type EditFormatFormValues = {
  [EditFormatFormName.Name]: string;
  [EditFormatFormName.FilePath]: string;
  [EditFormatFormName.Rename]: string;
  [EditFormatFormName.FormatType]: FormatVideoSelectType;
  [EditFormatFormName.ExportPath]: string;
};
