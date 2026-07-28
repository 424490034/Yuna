// info HTTP 请求 span presenter — 展示方法/URL/状态码 + 请求/响应头 tab
import type { SpanPresenter } from './types';
import { attrsOf, str, rawData } from './spanHelpers';

/** HTTP 请求 span — 展示方法/URL/状态码 + 请求/响应头 tab */
export const httpPresenter: SpanPresenter = {
  match: (node) => attrsOf(node).tags === 'HTTP',
  build: (node, t) => {
    const a = attrsOf(node);
    return {
      rows: [
        { label: t('trace.requestMethod'), value: str(a['http.method']) ?? '' },
        { label: t('trace.requestUrl'), value: str(a['http.url']) ?? '' },
        {
          label: t('trace.responseStatus'),
          value: [a['http.status'], a['http.statusText']]
            .filter(Boolean)
            .join(' '),
        },
      ],
      tabs: [
        { value: 'inputs', label: t('trace.inputs'), data: a.inputs },
        { value: 'outputs', label: t('trace.outputs'), data: a.outputs },
        {
          value: 'requestHeaders',
          label: t('trace.requestHeaders'),
          data: a['http.request.headers'],
        },
        {
          value: 'responseHeaders',
          label: t('trace.responseHeaders'),
          data: a['http.response.headers'],
        },
        { value: 'raw', label: t('message.tools.raw'), data: rawData(node) },
      ],
    };
  },
};
