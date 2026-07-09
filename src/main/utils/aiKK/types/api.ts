export type AIKKApiResponse<T> =
  | {
      /** 请求是否成功 */
      success: true;
      /** 稳定响应数据 */
      data: T;
    }
  | {
      /** 请求是否成功 */
      success: false;
      /** 稳定响应数据 */
      data: T;
      /** 错误信息 */
      error: string;
    };
