import { EVAL_PRELUDE_BRIDGE_NAME } from '../eval/evalPreludeHostCore';

/** eval 宿主桥函数名，供 dsm 命名空间回调 */
export const DSM_PRELUDE_BRIDGE = EVAL_PRELUDE_BRIDGE_NAME;

/** dsm 预置命名空间名称 */
export const DSM_PRELUDE_NAMESPACE = 'dsm';

/** 能够分发 dsm 动作的服务最小契约 */
export interface DsmPreludeInvoker {
  invoke(params: unknown): Promise<unknown>;
}

/** eval 宿主桥响应结构 */
export interface DsmPreludeResult {
  content: unknown[];
  details: { value: unknown };
}

/** 把 eval 命名空间调用转发到 dsm 服务 */
export async function dispatchDsmPrelude(
  invoker: DsmPreludeInvoker,
  namespace: string,
  params: unknown,
): Promise<DsmPreludeResult> {
  if (namespace !== DSM_PRELUDE_NAMESPACE) {
    throw new Error(`unknown prelude namespace: ${namespace}`);
  }
  const value = await invoker.invoke(params);
  return { content: [], details: { value } };
}

/** JS 侧 dsm 命名空间源码 */
export const DSM_JAVASCRIPT_PRELUDE = `(function () {
  'use strict';
  var scope = globalThis;
  if (typeof scope.${DSM_PRELUDE_BRIDGE} !== 'function') {
    return;
  }
  function call(action, parameters) {
    var defined = {};
    var input = parameters || {};
    Object.keys(input).forEach(function (key) {
      if (input[key] !== undefined) {
        defined[key] = input[key];
      }
    });
    defined.action = action;
    return scope.${DSM_PRELUDE_BRIDGE}('dsm', defined).then(function (response) {
      if (!response || typeof response !== 'object' || !response.details || !Object.prototype.hasOwnProperty.call(response.details, 'value')) {
        throw new Error('dsm returned an invalid response');
      }
      return response.details.value;
    });
  }
  function options(value, allowed) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      throw new TypeError('dsm options must be an object');
    }
    Object.keys(value).forEach(function (key) {
      if (allowed.indexOf(key) < 0) {
        throw new TypeError('Unknown dsm option: ' + key);
      }
    });
    return value;
  }
  function Database(descriptor) {
    this.id = descriptor.id;
    this.backend = descriptor.backend;
    this.ref = descriptor.ref;
    this.path = descriptor.path;
    this.info = descriptor.info;
    Object.defineProperty(this, '__lease', { value: descriptor.lease });
    Object.defineProperty(this, '__handle', { value: descriptor.handle });
    Object.freeze(this);
  }
  Database.prototype.handle = function () {
    return this.__handle;
  };
  Database.prototype.view = function (view) {
    return this.__run('view', { view: view === undefined ? 'overview' : view });
  };
  Database.prototype.exec = function (code, settings) {
    return this.__run('exec', Object.assign({ code: code }, options(settings || {}, ['timeout'])));
  };
  Database.prototype.rename = function (target, name) {
    return this.__run('rename', { target: target, name: name });
  };
  Database.prototype.comment = function (target, text, settings) {
    return this.__run('comment', Object.assign({ target: target, text: text }, options(settings || {}, ['repeatable'])));
  };
  Database.prototype.setType = function (target, decl) {
    return this.__run('setType', { target: target, decl: decl });
  };
  Database.prototype.makeFunction = function (target) {
    return this.__run('makeFunction', { target: target });
  };
  Database.prototype.save = function () {
    return this.__run('save', {});
  };
  Database.prototype.close = function (settings) {
    return this.__run('close', options(settings || {}, ['save']));
  };
  Database.prototype.__run = function (action, parameters) {
    return call(action, Object.assign({}, parameters, { lease: this.__lease, backend: this.backend }));
  };
  function openDescriptor(descriptor) {
    return new Database(descriptor);
  }
  scope.dsm = Object.freeze({
    open: function (path) {
      return call('open', { path: path }).then(openDescriptor);
    },
    list: function () {
      return call('list', {});
    },
    get: function (ref) {
      return call('get', { ref: ref }).then(openDescriptor);
    }
  });
})();
`;

/** Python 侧 dsm 命名空间源码 */
export const DSM_PYTHON_PRELUDE = `def _make_dsm():
    async def _call(action, parameters=None):
        payload = {key: value for key, value in (parameters or {}).items() if value is not None}
        payload["action"] = action
        response = await _yuna_prelude("dsm", payload)
        if not isinstance(response, dict) or not isinstance(response.get("details"), dict) or "value" not in response["details"]:
            raise RuntimeError("dsm returned an invalid response")
        return response["details"]["value"]

    class _Database:
        __slots__ = ("id", "backend", "ref", "path", "info", "_lease", "_handle")

        def __init__(self, descriptor):
            self.id = descriptor["id"]
            self.backend = descriptor["backend"]
            self.ref = descriptor["ref"]
            self.path = descriptor["path"]
            self.info = descriptor["info"]
            self._lease = descriptor["lease"]
            self._handle = descriptor["handle"]

        def __repr__(self):
            return f"dsm.Database({self.backend}:{self.id})"

        def handle(self):
            return self._handle

        async def _run(self, action, parameters=None):
            return await _call(action, {**(parameters or {}), "lease": self._lease, "backend": self.backend})

        async def view(self, view="overview"):
            return await self._run("view", {"view": view})

        async def exec(self, code, *, timeout=None):
            return await self._run("exec", {"code": code, "timeout": timeout})

        async def rename(self, target, name):
            return await self._run("rename", {"target": target, "name": name})

        async def comment(self, target, text, *, repeatable=False):
            return await self._run("comment", {"target": target, "text": text, "repeatable": repeatable})

        async def set_type(self, target, decl):
            return await self._run("setType", {"target": target, "decl": decl})

        async def make_function(self, target):
            return await self._run("makeFunction", {"target": target})

        async def save(self):
            return await self._run("save")

        async def close(self, *, save=True):
            return await self._run("close", {"save": save})

    class _Dsm:
        __slots__ = ()

        def __repr__(self):
            return "dsm"

        async def open(self, path):
            return _Database(await _call("open", {"path": path}))

        async def list(self):
            return await _call("list")

        async def get(self, ref=None):
            return _Database(await _call("get", {"ref": ref}))

    return _Dsm()


dsm = _make_dsm()
del _make_dsm
`;
