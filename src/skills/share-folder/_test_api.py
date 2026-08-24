# -*- coding: utf-8 -*-
import urllib.request, json

base = 'http://127.0.0.1:14520'

def call(method, path, body=None):
    req = urllib.request.Request(base + path, method=method)
    req.add_header('Content-Type', 'application/json')
    if body is not None:
        req.data = json.dumps(body).encode('utf-8')
    try:
        r = urllib.request.urlopen(req, timeout=8)
        return r.status, json.loads(r.read().decode('utf-8', 'ignore'))
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode('utf-8', 'ignore')
    except Exception as e:
        return -1, str(e)

# 测试各接口是否存在
tests = [
    ('GET', '/public-api/public/share/folder/running/list'),
    ('POST', '/public-api/public/share/folder/start', {'id': 13}),
    ('POST', '/public-api/public/share/folder/add', {}),
    ('POST', '/public-api/public/share/folder/edit', {}),
    ('POST', '/public-api/public/share/folder/stop', {'id': 13}),
]
for t in tests:
    method = t[0]; path = t[1]; body = t[2] if len(t) > 2 else None
    status, resp = call(method, path, body)
    print(f'--- {method} {path} -> {status} ---')
    if isinstance(resp, dict):
        print('  keys:', list(resp.keys())[:10])
        s = json.dumps(resp, ensure_ascii=False)
        print('  ', s[:200])
    else:
        print('  ', str(resp)[:200])
