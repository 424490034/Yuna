import { Router } from 'express';
import { BrowserWindow } from 'electron';
import { RequestRequestEnum, SourceEnum } from '../consts/router';
import { PostType } from '../router';
import { store } from '../io/index';
import windowClass from '../mainWindow';
import { PublicNodeIPCServerUrl } from '../consts/publicRouter';
import {
  PublicLogicStrategyPattern,
  PublicNeedCustomPostRequestUrl,
} from '../publicRouter';
import { StoreApi } from 'src/main/preload';

type ErrorResponseBody = {
  code: string;
  message: string;
};

type ErrorWithMeta = {
  statusCode?: unknown;
  code?: unknown;
  message?: unknown;
};

const pickNumber = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;

const pickString = (value: unknown): string | undefined =>
  typeof value === 'string' ? value : undefined;

const toErrorResponse = (error: unknown): { statusCode: number; body: ErrorResponseBody } => {
  if (error instanceof Error) {
    const meta = error as ErrorWithMeta;
    const statusCode = pickNumber(meta.statusCode) ?? 500;
    const code = pickString(meta.code) ?? error.name ?? 'SERVER_ERROR';

    return {
      statusCode,
      body: {
        code,
        message: error.message || '服务异常',
      },
    };
  }

  return {
    statusCode: 500,
    body: {
      code: 'SERVER_ERROR',
      message: '服务异常',
    },
  };
};

type RegisterRouterProps = {
  store: StoreApi;
  mainWindow: BrowserWindow;
  router: Router;
};

type IpcKey = keyof typeof PublicNodeIPCServerUrl;

type RegisterRouterPostProps = {
  key: IpcKey;
} & RegisterRouterProps;

const registerFunc = async (
  { key, ...datas }: RegisterRouterPostProps,
  type: RequestRequestEnum,
) => {
  const { router } = datas;

  const requestType = type.toLowerCase();

  router?.[requestType as 'post' | 'get']?.(
    PublicNodeIPCServerUrl[key],
    async (req, res) => {
      try {
        const logic = PublicLogicStrategyPattern[
          PublicNodeIPCServerUrl[key]
        ];
        const data = await (
          typeof logic === 'function'
            ? logic({
                ...datas,
                source: SourceEnum.Request,
                requestBody: req,
                responseBody: res,
              })
            : undefined
        );

        if (res.headersSent) {
          return;
        }

        if (data?.status === 'info') {
          res.status(410).json({
            message: data?.message || '前置项未匹配',
          });
        } else {
          res.status(200).json(data);
        }
      } catch (e) {
        // eslint-disable-next-line no-console
        console.log('>>>>>>>>>>>>>>>>>>>>>>', e);

        if (res.headersSent) {
          return;
        }

        const { statusCode, body } = toErrorResponse(e);
        res.status(statusCode).json(body);
      }
    },
  );
};

type RegisterOrBatchRegisterProps = {
  routerType: PostType;
} & RegisterRouterPostProps;

const registerOrBatchRegister = ({
  routerType,
  ...rest
}: RegisterOrBatchRegisterProps) => {
  if (Array.isArray(routerType)) {
    routerType.forEach((key: RequestRequestEnum) => {
      registerFunc(rest, key);
    });
    return;
  }
  registerFunc(rest, routerType);
};

export const registerPublicRouter = (router: Router) => {
  const registerKeys = Object.keys(PublicNodeIPCServerUrl);

  registerKeys.forEach((registerKey) => {
    const key = registerKey as IpcKey;

    const routerType =
      PublicNeedCustomPostRequestUrl[
        PublicNodeIPCServerUrl[key as keyof typeof PublicNodeIPCServerUrl]
      ] ?? RequestRequestEnum.Post;

    registerOrBatchRegister({
      routerType,
      key,
      store,
      mainWindow: windowClass.mainWindow as BrowserWindow,
      router,
    });
  });

  return router;
};
