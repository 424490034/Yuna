# aria2

Source code: https://github.com/agalwood/aria2

## CA bundle

`ca-bundle.crt` contains the Mozilla root certificates exposed by Node.js `tls.rootCertificates`.
It is passed to aria2 through `--ca-certificate` so HTTPS downloads work without relying on the
Windows certificate store.

Regenerate with:

```bash
node -e "const fs=require('node:fs');const tls=require('node:tls');fs.writeFileSync('assets/aria2/ca-bundle.crt',tls.rootCertificates.join('\n')+'\n')"
```
