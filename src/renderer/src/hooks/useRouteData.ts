import {
  useLocation,
  useParams,
  useSearchParams,
  Location,
} from 'react-router-dom';
import { parseQueryString } from '../utils/parseQueryString';

export enum RouteEnum {
  Meta = 'meta',
  Params = 'params',
  Query = 'query',
  Search = 'search',
}

type RouteDataReturn<V, L> = [
  {
    meta: Record<string, V>;
    params: Record<string, string | undefined>;
    query: URLSearchParams;
    location: Location<L>;
  },
  {
    getRouteData: <T>(dataKey: string, type?: RouteEnum) => T | null;
  }
];

export const useRouteData = <V, L>(): RouteDataReturn<V, L> => {
  const location = useLocation();
  const params = useParams();
  const [searchParams] = useSearchParams();
  const windowSearch = window.location.search;
  const windowSearchParams = windowSearch
    ? parseQueryString(windowSearch)
    : undefined;

  // Assuming meta information is provided somehow, possibly through a custom solution or context
  const meta = {}; // You need to define how to get meta in your application

  const getRouteData = <T>(dataKey: string, type?: RouteEnum): T | null => {
    if (type) {
      const typeEnum = {
        [RouteEnum.Meta]: meta,
        [RouteEnum.Params]: params,
        [RouteEnum.Query]: searchParams,
        [RouteEnum.Search]: windowSearchParams,
      };

      const data = typeEnum[type as RouteEnum]?.[dataKey as keyof typeof meta];
      return data ? (data as T) : null;
    }

    const metaValue = meta?.[dataKey as keyof typeof meta];
    const paramsValue = params?.[dataKey];
    const queryValue = searchParams.get(dataKey);
    const windowSearchValue = windowSearchParams?.[dataKey];

    return (metaValue ||
      paramsValue ||
      queryValue ||
      windowSearchValue) as T | null;
  };

  return [{ meta, params, query: searchParams, location }, { getRouteData }];
};
