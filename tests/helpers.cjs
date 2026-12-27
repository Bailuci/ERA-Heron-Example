/* eslint-disable @typescript-eslint/no-require-imports, import-x/no-nodejs-modules, import-x/no-dynamic-require -- 在 Node 里运行的 CommonJS 测试 */
// 测试辅助, 没有测试用例.
// 不经过 webpack: 用 typescript.transpileModule 把卡里的 ts 转成 CommonJS 执行, 相对导入递归加载,
// 酒馆助手提供的全局变量 (z、_) 当作参数传进去. 因此能这样测的只有不碰酒馆接口的纯函数 (共享/ 和 schema.ts).
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const _ = require('lodash');
const YAML = require('yaml');
const z = require('zod');

const ROOT = path.join(__dirname, '..');
const CARD = path.join(ROOT, 'src', 'ERA-Heron示例卡');
const GLOBALS = { z, _ };

const cache = new Map();
function load_ts(file) {
  const filename = [file, `${file}.ts`].find(item => fs.existsSync(item) && fs.statSync(item).isFile());
  if (!filename) throw new Error(`找不到 ${file}`);
  if (cache.has(filename)) return cache.get(filename).exports;
  const { outputText } = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
    fileName: filename,
  });
  const module = { exports: {} };
  cache.set(filename, module);
  const local_require = request =>
    request.startsWith('.') ? load_ts(path.resolve(path.dirname(filename), request)) : require(request);
  new Function(...Object.keys(GLOBALS), 'module', 'exports', 'require', outputText)(
    ...Object.values(GLOBALS),
    module,
    module.exports,
    local_require,
  );
  return module.exports;
}

/** 加载卡里的源码, 例如 card('共享/钩子.ts') */
const card = name => load_ts(path.join(CARD, ...name.split('/')));
/** 读卡里的文本文件 */
const read = name => fs.readFileSync(path.join(CARD, ...name.split('/')), 'utf8').replace(/\r\n/g, '\n');
/** index.yaml 的内容, 测试直接用卡里真正的设置和字段规则, 不另抄一份 */
const config = YAML.parse(read('index.yaml'), { merge: true });

/** 开场白里的初始变量, 去掉 $ 字段 */
function openingVars(index) {
  const text = read(`第一条消息/${index}.txt`).match(/<VariableInsert>([\s\S]*?)<\/VariableInsert>/)[1];
  return JSON.parse(text, (_key, value) =>
    _.isPlainObject(value) ? _.omitBy(value, (_value, key) => key.startsWith('$')) : value,
  );
}

/** 可重放的伪随机数 (mulberry32), 当作 ctx.random */
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * ERA-Heron 仓库自带的假聊天: 用真实的 ERA 源码执行指令、跑钩子、重算楼层.
 * 在环境变量 ERA_HERON_DIR、本仓库旁边、上两级目录里找. 找不到, 或者那边还没有 pnpm install, 就返回 null,
 * 依赖它的测试自己跳过.
 */
function eraChat() {
  const dirs = [
    process.env.ERA_HERON_DIR,
    path.join(ROOT, '..', 'ERA-Heron'),
    path.join(ROOT, '..', '..', 'ERA-Heron'),
  ];
  for (const dir of dirs) {
    const file = dir && path.join(dir, 'tests', 'chat.cjs');
    if (!file || !fs.existsSync(file)) continue;
    try {
      return require(file);
    } catch (error) {
      console.warn(`${file} 加载失败, 跳过需要 ERA-Heron 的测试: ${error.message.split('\n')[0]}`);
    }
  }
  return null;
}

module.exports = { card, read, config, openingVars, mulberry32, eraChat };
