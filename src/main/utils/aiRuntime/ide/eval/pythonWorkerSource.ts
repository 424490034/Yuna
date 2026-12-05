// 通过 python -u -c 注入的内联 Python 工作进程源码
export const PYTHON_WORKER_SOURCE = String.raw`
import ast
import builtins
import io
import json
import os
import sys
import traceback

# Keep a private descriptor for protocol frames before repointing fd 1.
_proto_fd = os.dup(sys.__stdout__.fileno())
_proto = os.fdopen(_proto_fd, "w", encoding="utf-8", errors="backslashreplace", buffering=1)
_control_fd = os.dup(sys.__stdin__.fileno())
_control = os.fdopen(_control_fd, "r", encoding="utf-8")
try:
    _null_out = os.open(os.devnull, os.O_WRONLY)
    os.dup2(_null_out, sys.__stdout__.fileno())
    os.close(_null_out)
    _null_in = os.open(os.devnull, os.O_RDONLY)
    os.dup2(_null_in, sys.__stdin__.fileno())
    os.close(_null_in)
except OSError:
    pass

# Persistent user namespace shared by every cell.
_namespace = {"__name__": "__main__", "__builtins__": builtins}


def _value_kind(value):
    if value is None:
        return "null"
    if isinstance(value, bool):
        return "boolean"
    if isinstance(value, (int, float)):
        return "number"
    if isinstance(value, str):
        return "string"
    if isinstance(value, (list, tuple)):
        return "array"
    if isinstance(value, dict):
        return "object"
    return "object"


def _value_text(value, kind):
    if kind == "null":
        return "null"
    if kind == "string":
        return value
    try:
        return repr(value)
    except Exception:
        return "<" + type(value).__name__ + ">"


def _execute(code):
    stdout = io.StringIO()
    stderr = io.StringIO()
    previous_out = sys.stdout
    previous_err = sys.stderr
    sys.stdout = stdout
    sys.stderr = stderr
    has_value = False
    value = None
    try:
        module = ast.parse(code, filename="<cell>", mode="exec")
        body = module.body
        if body and isinstance(body[-1], ast.Expr):
            if len(body) > 1:
                partial = ast.Module(body=body[:-1], type_ignores=[])
                exec(compile(partial, "<cell>", "exec"), _namespace)
            expression = ast.Expression(body=body[-1].value)
            value = eval(compile(expression, "<cell>", "eval"), _namespace)
            has_value = value is not None
        else:
            exec(compile(module, "<cell>", "exec"), _namespace)
        kind = _value_kind(value) if has_value else "undefined"
        return {
            "status": "ok",
            "stdout": stdout.getvalue(),
            "stderr": stderr.getvalue(),
            "value": _value_text(value, kind) if has_value else None,
            "valueKind": kind,
        }
    except BaseException as error:
        formatted = "".join(traceback.format_exception(type(error), error, error.__traceback__))
        return {
            "status": "error",
            "stdout": stdout.getvalue(),
            "stderr": stderr.getvalue(),
            "error": {
                "name": type(error).__name__,
                "message": str(error),
                "traceback": formatted.rstrip("\n"),
            },
        }
    finally:
        sys.stdout = previous_out
        sys.stderr = previous_err


def _emit(frame):
    _proto.write(json.dumps(frame, ensure_ascii=False) + "\n")
    _proto.flush()


# Tool bridge state shared by every cell.
_tool_counter = 0
_current_cell_id = None


def _tool_call(name, **kwargs):
    global _tool_counter
    if not isinstance(name, str) or not name:
        raise RuntimeError("tool name must be a non-empty string")
    _tool_counter += 1
    call_id = str(_tool_counter)
    _emit(
        {
            "type": "tool-call",
            "id": _current_cell_id,
            "callId": call_id,
            "name": name,
            "args": kwargs,
        }
    )
    line = _control.readline()
    if not line:
        raise RuntimeError("eval tool bridge closed")
    try:
        reply = json.loads(line)
    except Exception as error:
        raise RuntimeError("invalid eval tool bridge reply: " + str(error))
    if reply.get("type") != "tool-result" or reply.get("callId") != call_id:
        raise RuntimeError("unexpected eval tool bridge reply")
    if not reply.get("ok"):
        code = reply.get("code") or "tool-error"
        message = reply.get("error") or "tool call failed"
        raise RuntimeError(str(code) + ": " + str(message))
    return reply.get("value")


_namespace["tool"] = _tool_call


async def _yuna_prelude(namespace, parameters=None):
    """Invoke one eval prelude capability through the host prelude bridge."""
    return _tool_call("__yuna_prelude__", namespace=namespace, parameters=parameters)


_namespace["_yuna_prelude"] = _yuna_prelude


# 通知宿主工作进程已就绪，可开始接收单元格
_emit({"type": "ready"})


for _line in _control:
    try:
        _request = json.loads(_line)
    except Exception:
        continue
    if _request.get("type") == "exit":
        break
    _current_cell_id = _request.get("id")
    _frame = _execute(_request.get("code") or "")
    _frame["id"] = _request.get("id")
    _frame["type"] = "result"
    _emit(_frame)
`;
