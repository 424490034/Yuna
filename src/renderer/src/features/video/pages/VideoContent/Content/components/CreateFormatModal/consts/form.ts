import { FormatVideoSelectType } from '../../../../../../../../consts/video';

export enum CreateFormatFormName {
  ExportPath = 'exportPath',
  VideoList = 'videoList',

  // info 批量视频字段
  Name = 'name',
  FilePath = 'filePath',
  Rename = 'rename',
  FormatType = 'formatType',
}

export type FormatFormList = {
  [CreateFormatFormName.Name]: string;
  [CreateFormatFormName.FilePath]: string;
  [CreateFormatFormName.Rename]: string;
  [CreateFormatFormName.FormatType]?: FormatVideoSelectType;
};

export type CreateFormatFormValues = {
  [CreateFormatFormName.ExportPath]: string;
  [CreateFormatFormName.VideoList]: FormatFormList[];
};
