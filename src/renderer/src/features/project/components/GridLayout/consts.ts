// info 窗口类型 - 单个窗口对应数据key
export enum WidgetType {
  DocsWidget = 'DOCS_WIDGET',
  DescWidget = 'DESC_WIDGET',
  EmptyWidget = 'EMPTY_WIDGET',
  // QuickWidget = 'QUICK_WIDGET',
}

// info 窗口组件类型
export enum WidgetContentType {
  TextWidget = 'TEXT_WIDGET',
  InfoWidget = 'INFO_WIDGET',
  EmptyWidget = 'EMPTY_WIDGET',
}

export type WidgetListDataInfoType = {
  title?: string;
  widgetContentType?: WidgetContentType;
  hasDatePicker?: boolean;
};

type WidgetListDataType = Record<WidgetType, WidgetListDataInfoType>;

// info 组件对应映射
export const WidgetListData: WidgetListDataType = {
  [WidgetType.DocsWidget]: {
    title: '文档详情',
    widgetContentType: WidgetContentType.TextWidget,
  },
  [WidgetType.DescWidget]: {
    title: '基础说明',
    widgetContentType: WidgetContentType.TextWidget,
  },
  [WidgetType.EmptyWidget]: {
    title: '空卡片',
    widgetContentType: WidgetContentType.TextWidget,
  },
};
