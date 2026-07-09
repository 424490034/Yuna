import fs from 'fs';

export function readFilesSync(folderPath: string): Promise<string[]> {
  return new Promise((resolve, reject) => {
    fs.readdir(folderPath, (err, files) => {
      if (err) {
        reject(err);
      } else {
        Promise.all(
          files.map((fileName) => {
            const filePath = `${folderPath}/${fileName}`;
            return new Promise((resolveInner, rejectInner) => {
              fs.stat(filePath, (err, stats) => {
                if (err) {
                  rejectInner(err);
                } else {
                  if (stats.isFile()) {
                    resolveInner(filePath);
                  } else if (stats.isDirectory()) {
                    readFilesSync(filePath)
                      .then(resolveInner)
                      .catch(rejectInner);
                  }
                }
              });
            });
          })
        )
          .then((files) => {
            resolve(files as string[]);
          })
          .catch((error) => {
            reject(error);
          });
      }
    });
  });
}

export function flattenNestedArray(arr: string[]) {
  return arr.reduce<string[]>((flat, item) => {
    if (Array.isArray(item)) {
      flat.push(...flattenNestedArray(item));
    } else {
      flat.push(item);
    }
    return flat;
  }, []);
}

export async function dnymicImport(filePath: string) {
  const filePaths = await readFilesSync(filePath);
  const routerPaths = flattenNestedArray(filePaths);

  return routerPaths;
}
