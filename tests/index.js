/* eslint-disable @typescript-eslint/no-require-imports, import-x/no-nodejs-modules, import-x/no-dynamic-require -- 在 Node 里运行的 CommonJS 测试 */
// 让 `node --test tests/` 在 Node 22 上也能跑: Node 22 把目录参数当成模块路径, 加载的就是本文件.
// 较新的 Node 会自己展开目录, 用不到它.
const fs = require('node:fs');
const path = require('node:path');

for (const name of fs.readdirSync(__dirname).sort()) {
  if (name.endsWith('.test.cjs')) require(path.join(__dirname, name));
}
