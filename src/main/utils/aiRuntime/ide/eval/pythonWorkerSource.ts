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


for _line in _control:
    try:
        _request = json.loads(_line)
    except Exception:
        continue
    if _request.get("type") == "exit":
        break
    _frame = _execute(_request.get("code") or "")
    _frame["id"] = _request.get("id")
    _frame["type"] = "result"
    _emit(_frame)
`;
