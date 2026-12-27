# ERA-Heron示例卡

[ERA-Heron](https://github.com/Bailuci/ERA-Heron) 的示例角色卡。自带盖在聊天区上的同层界面，也保留常规楼层状态栏；ERA 的主要能力都对应着一处看得见的玩法，方便照着拆。

- **下载**：[ERA-Heron-Example.png](https://github.com/Bailuci/ERA-Heron-Example/releases/latest/download/ERA-Heron-Example.png)（总是最新一版；历次版本见 [Releases](https://github.com/Bailuci/ERA-Heron-Example/releases)）。导入酒馆后卡名显示为 `ERA-Heron示例卡`。
- **ERA 制卡规范**：[ERA制卡规范.md](ERA制卡规范.md)，做自己的 ERA 卡时可以对照。
- **设计思路**：世界观、人物秘密和取舍理由见 [设计方案.md](设计方案.md)（含剧透）。

## 玩法

- 两个开局，在第 0 楼切换：**渡口来人**（测潮员，鱼市，平静期）和**灯下学徒**（守灯学徒，灯塔岬，异变期）。
- 潮水约 12.4 小时一个来回。低潮时沉钟礁露出水面，才能去赶海，捡回潮物。
- 雾兆升到 60 进入异变期，回落到 30 恢复平静。提灯点着能压住雾，灯油要花钱买。
- 检定掷 d20，加属性、灯光和状态修正。结果由工具算，模型只负责写。
- 三个人物的秘密围着丢失的钟舌互相咬合，靠好感和线索一点点问出来。

需要：酒馆助手（实测 4.12.2）、开启角色卡局部正则和角色脚本。ERA 脚本通过网络导入 `ERA-Heron@v2.1.0`，卡里声明的最低版本也是 2.1.0。

导入后，在角色面板里点“导入内嵌世界书”。想用分步更新和正文前规划，在 ERA 面板“分步更新”页配好接口后打开；不开也能正常玩。

## 从源码构建

需要 Node 22.18 以上和 pnpm。在仓库根目录执行：

```powershell
pnpm install
```

```powershell
pnpm era-init
```

```powershell
pnpm typecheck
```

```powershell
pnpm test
```

```powershell
node 打包.mjs
```

`pnpm test` 在 Node 里直接跑 `共享/` 下的钩子和过滤器，不用打开酒馆。其中两项用到 [ERA-Heron](https://github.com/Bailuci/ERA-Heron) 仓库自带的假聊天，用真实的 ERA 源码验证“逐楼结算和完全重算结果一致”：把 ERA-Heron 克隆到本仓库旁边并在里面 `pnpm install`，或用环境变量 `ERA_HERON_DIR` 指定位置。找不到时这两项自动跳过。

产物是 `dist/ERA-Heron示例卡/ERA-Heron示例卡.png`。世界书内容有改动时，导入后还要在角色面板重新导入内嵌世界书。

`打包.mjs` 依次做：生成开场变量 → 检查状态栏里没有会被酒馆正则改写的写法（`$1`、`{{`、`<user>`、反引号围栏等） → webpack → 把两个脚本内联进卡里（不依赖任何远程地址） → `tavern_sync bundle`。

## 目录

```text
src/ERA-Heron示例卡/
├─ index.yaml            角色卡与世界书清单、正则、脚本、脚本设置、角色卡变量
├─ schema.ts             变量结构 (registerEraSchema)
├─ initvar.yaml          共用初始变量
├─ 第一条消息/           两个开场的正文与各自的 initvar 覆盖
├─ 共享/规则.ts          脚本和界面共用的常量与纯函数 (潮位、价目、人名简称)
├─ 共享/钩子.ts          前置钩子与全卡唯一的后置钩子
├─ 共享/条目.ts          条目过滤器: 载体条目、按用途分流
├─ 脚本/扩展/index.ts    注册钩子、过滤器、公式函数, 实现工具
├─ 脚本/同层前端/
│  ├─ index.ts           在聊天区上挂载界面 iframe
│  ├─ store.ts           游戏逻辑: 回合流程、按钮写入、自检
│  ├─ lib/turn.ts        分步更新开关、generate() 的历史与注入
│  ├─ lib/story.ts       正文清洗、行动选项、指令块提取
│  └─ ui/                Vue 组件
├─ 界面/状态栏.html      常规楼层状态栏 (打包时转成正则替换内容)
└─ 世界书/               见下文
tests/
├─ helpers.cjs           在 Node 里加载卡的 ts 源码, 找 ERA-Heron 的假聊天
├─ index.js              让 `node --test tests/` 在 Node 22 上也能跑
└─ 规则.test.cjs         钩子、过滤器、重算一致
```

`构建/` 和 `界面/状态栏.regex.txt` 是打包生成的，不要手改。`util/era.ts`、`util/era_front.ts` 和 `exported.era.d.ts` 来自 ERA-Heron 的 `开发工具/`，升级 ERA 时一起更新。

## 特性索引

下表路径省略 `src/ERA-Heron示例卡/`。

### 变量体系

| 特性 | 位置 | 在玩法里是什么 |
| :--- | :--- | :--- |
| Zod 结构：严格数字、钳制、枚举、`.describe()`、`.prefault()` | `schema.ts` | 铜钱和物品数量越界是**拒绝**，生命等是**钳制** |
| `$template` | `initvar.yaml` | 背包物品、人物、任务的统一结构 |
| `$meta.necessary` | `schema.ts` 的 `.meta({ era })`（`pnpm era-init` 写成 `$meta`）；信物写在两个开场的 initvar 里 | 核心节点、背包和信物不能删 |
| `$meta.updatable: false` | `schema.ts` 的 `公式` | 模型能调用公式，改不了公式 |
| `$meta.unInsertAble` | `第一条消息/*.initvar.yaml` 的信物 | 信物不能被加字段 |
| `_` 只读字段 + 脚本设置“下划线只读” | `_姓名`、`_出身`；`index.yaml` | 姓名和出身固定 |
| 程序账本 `_ledger` | `schema.ts`；`共享/钩子.ts` | 记“上次结算到几点、灯是否点着、本回合结算了什么”。模型写不进来，跟着楼层回滚 |
| 轻量数组与布尔 | `主角.状态`、`主角.提灯.点亮` | `<VariablePatch>` 增删标签、`toggle` 开关灯 |
| 字段规则（不用写脚本） | `index.yaml` 的角色卡变量 `ERA字段规则` | 铜钱一回合最多进账 80、好感最多变 10；初见写下就不能改；状态标签最多 8 个；用光的物品自动移除；生命和心力上限按等级自动算 |
| `$expr` + `call(公式.xxx, ...)` | `公式`；`世界书/ERA/表达式规则.txt` | 讨价、赶海收成、受寒损耗 |

### 脚本能力（在 `脚本/扩展/index.ts` 注册）

| 特性 | 名称 | 做什么 |
| :--- | :--- | :--- |
| `registerEraSchema` | | 注册结构 |
| before 钩子 | `蜃湾.人名归一` | 执行前改写指令：模型把“苏阿满”写成“阿满”时改回全名，不会多出一个人 |
| after 钩子 | `蜃湾.时间与潮汐` | 时间进位、换日天气（`ctx.random()`）、潮位（`ctx.math`）、灯油、雾兆与阶段、升级、任务达标；用 `ctx.changedBy()` 认出是谁改的：模型改了天气、阶段、等级、休整日就退回，界面和工具改的放行。实现在 `共享/钩子.ts` |
| `<EraFCall>` 工具 | `检定`、`赶海` | zod 参数、结构化 `result`、随机数用 `ctx.random()` |
| `registerEraExprFn` | `加值` | 属性加值 |
| 条目过滤器 | `蜃湾.动态条目` | 按区域和阶段开关条目；三个载体条目和潮汐告示牌返回按变量拼好的文字，按 `ctx.purpose` 决定给哪个模型。实现在 `共享/条目.ts`，只在内存里生效，不写世界书 |

几条写法值得照抄：

- 简单规则先用字段规则，做不到再写钩子。同一个字段不要两边都限。
- 全卡只有一个后置钩子，各条规则在 `settleFloor` 里按固定顺序执行。
- “时间过去了多久”和 `_ledger.已结算` 比，不和 `old_stat` 比：玩家楼里的规划改过时间时，`old_stat` 会漏算。
- 派生值只在钩子里算，不在 `era:writeDone` 里回写。
- 钩子和过滤器写成 `共享/` 里的纯函数，注册脚本只管接线，这样才能在 Node 里测试。

### 世界书

| 内容 | 位置 | 标记 |
| :--- | :--- | :--- |
| 操作规则、表达式规则、意图说明（含 6 个 ERA 宏） | `世界书/ERA/` | 名称一字不差，框架按名识别 |
| 总纲、三个人物 | `世界书/设定/` | `[era_both]` |
| 叙事与节奏、工具结算回执 | `世界书/设定/` | 无标记，只给剧情模型 |
| 蜃湾-剧情现状 | `共享/条目.ts` 拼内容 | 无标记，只给剧情模型。文件里关闭 |
| 蜃湾-在场与提及人物 | 同上 | `[era_both]`，剧情模型看好感与印象，更新模型看该更新谁。文件里关闭 |
| 蜃湾-更新提醒 | 同上 | `[era_update]`，合法地点、人物全名、标签下标。文件里关闭 |
| 区域 ×4、阶段 ×2、潮汐告示牌 | `世界书/动态/` | `[era_both]`，文件里全部关闭 |
| 深夜雾警 (EJS 条件条目) | `世界书/动态/深夜雾警_EJS.txt` | `[era_both]`，雾兆 ≥ 45 且未点提灯时激活 |
| 身心结算、人情结算、行动检定规划 | `世界书/结算/` | `[era_update:身心]`、`[era_update:人情]`、`[era_plan]` |

开启分步更新后，带着全部变量的意图说明只发给更新模型。剧情模型看到的变量由“剧情现状”和“在场与提及人物”两个载体条目挑好了给它，不收全部变量。
没开分步更新时 ERA 不认 `[era_update]`，“更新提醒”改发给剧情模型，因为这时由它写指令。
剧情类条目都不要求模型写指令，所以两种更新方式可以直接切换。

判断“剧情里提到了谁”有个坑：过滤器的 `ctx.text` 是楼层原文，开场白的 `<VariableInsert>` 里有全部人名，不先去掉指令块，第一回合人人都算被提到。

### 同层界面（`脚本/同层前端/`）

| 接口 | 位置（`store.ts` / `turn.ts` / `index.ts`） |
| :--- | :--- |
| `requireEra('2.1.0')`，另用 `Era.features` 检查能力 | 启动初始化 |
| `defineEraDataStore(Schema)` 只读响应式 | `useEraStore` |
| `store.commit(…, { atomic, key })` | `commitAtomic`：购买、出售、使用、丢弃、移动、领赏 |
| `store.patch(…)` | `toggleLamp` |
| `Era.applyText(…, { atomic, key })` + `$expr` | `rest`（休整一夜） |
| `Era.simulate` | `refreshQuotes`（讨价预览）、`selfCheck` |
| `Era.checkSchema` | `selfCheck`（工坊页） |
| `util/era_front.ts` 的 `appendFloor`、`deleteFloors`、`waitForFloor` | 建玩家楼和剧情楼、撤销与重写、切开场；都会等 ERA 算完 |
| `Era.extra.wait / plan / run / autoRun / settings / planInjection / abort / status` | `sendAction`、`maybeRunExtra`、`readExtraSettings` |
| `Era.setMessageText`、`Era.keepMessageKey` | `reviseFloor`、`previewRevision` |
| `Era.getVarsAt` | `snapshotAt`（记事页）、状态栏 |
| `era:toolResult`、`era:extraStatus` | 事件监听 |
| 真全屏三态与层级隔离 | `脚本/同层前端/index.ts`（`z-index: 20000` < ERA 面板 `30000`，`fullscreen` / `embedded` / `collapsed` + 原生 Fullscreen API + `Esc` 退出） |

任务页的“重复提交 (演示幂等键)”按钮用同一个键再提交一次，结果是 `skipped`。

### 状态栏与正则

`界面/状态栏.html`：最新楼监听 `era:writeDone` 实时刷新，旧楼用 `Era.getVarsAt` 定格；只用 `.text()` 写变量内容。
`index.yaml` 里前 5 条是 ERA 的标准正则（状态栏模板换成本卡的，最大深度 8），第 6 条把 `<行动选项>` 从提示词里去掉。

## 做同层界面时要知道的事

1. **幂等键只在同一楼内去重。** `commit` / `applyText` 的 `key` 记在目标楼上。跨楼的“只能一次”要靠变量本身把关：领赏看任务状态，休整看 `时间.休整日`。
2. **`generate()` 不等于点发送。** 它不注入规划摘要、不自动触发分步更新：本卡按框架相同的文字注入 `<本轮结算>`，并手动调 `Era.extra.autoRun`。条目过滤器会在 `generate()` 里运行（`generateRaw()` 不运行），需要酒馆助手 4.10.0 以上；本卡用 `Era.features.includes('generateFilters')` 判断，不支持时才在 `lib/turn.ts` 用同一个判定函数自己注入动态条目。
3. **酒馆助手删楼和切开场后要让 ERA 同步。** `deleteChatMessages` / `setChatMessages` 默认不通知 ERA，只删不同步时变量不会回滚。本卡用 `util/era_front.ts` 的 `deleteFloors`、`waitForFloor`，它们会调用 `Era.sync('auto')` 并等它算完；删多楼时从后往前逐楼删，避免酒馆助手报 `swipe_id` 错误。
4. **没有用第 0 楼的 iframe 承载界面，也绝不 reparent `#xinwan-layer`。** 酒馆助手的渲染深度和聊天消息加载数都会让第 0 楼销毁；因此由角色脚本将 `#xinwan-layer` 始终挂载在 `document.body` 下，切换「全屏沉浸 (`fixed inset:0; z-index:20000`) / 嵌入聊天区 (`ResizeObserver` 贴合 `#sheld; z-index:35`) / 收起」时只改样式，绝不移动 DOM 节点以免 iframe 重载。全屏层 `z-index: 20000` 低于 ERA 面板 (`z-index: 30000`)，任何状态下均可随时点开 ERA 悬浮球。
5. **回合楼层只是被盖住，没有设 `is_hidden`。** 隐藏的楼不进提示词。
6. **不要对楼层正文跑完整宏引擎。** 回复里一句 `{{getglobalvar::…}}` 就能把全局变量（可能含接口密钥）显示出来。本卡只替换 `{{user}}`、`<user>`、`{{char}}`。
7. **从原文里截取任何标签块之前，先去掉思考内容。** 模型常在思考里提到 `<行动选项>` 这类标签名；直接匹配会把思考、正文和指令一起截走，写回去后同一个工具调用会执行两次。见 `lib/story.ts` 的 `extractOptionsBlock`。
8. **`initvar` 里不要写 `<user>` 这类写法。** ERA 解析指令时自己只展开 `{{user}}` 和 `{{char}}`；`<user>` 实测按字面量存进了变量。

## 本卡没有演示的：指令外层标签

ERA 的脚本设置 `指令外层标签` 可以让它只执行某个标签里面的指令，例如设成 `ERA_Update` 后，只有 `<ERA_Update>…</ERA_Update>` 里的 `<VariableEdit>` 等才算数。模型在正文里顺口提到指令标签、或者把草稿写在标签外时，不会被误执行。

本卡没有开它。想在自己的卡里用，要在**建卡时**就定下来，并且一起改这几处：

1. **脚本设置**：`index.yaml` 里 ERA 脚本的变量加上 `指令外层标签: ERA_Update`。
2. **告诉模型**：在 `ERA 变量意图说明` 里写明“所有变量指令都包在 `<ERA_Update>` 里”。不要写进 `ERA 变量操作规则`，面板的“更新旧卡的规则”会整体覆盖那一条。
3. **开场白**：开场白里的初始变量块同样要包在外层标签里，否则新聊天的初始变量不会写入。本卡的开场变量由 `pnpm era-init` 生成，要改的是 `era_init.mts`。
4. **隐藏正则**：加一条把 `<ERA_Update>` 和 `</ERA_Update>` 这两个标签本身隐藏掉的局部正则（显示和提示词都要），里面的指令块仍由原来的 `ERA 数据隐藏正则` 处理。
5. **同层界面的正文清洗**：`lib/story.ts` 去指令块时要连外层标签一起去掉。

不用自己处理的：ERA 自己写进正文的内容（写入事件追加的指令块、正文前规划的 `<era_plan>`）会自动包上外层标签；分步更新的 `<era_extra>` 不受外层标签限制。

注意：这个设置只对新建的聊天起作用（`ERAMetaData.ParserVersion` 为 2 及以上的聊天），而且是重算时现读的。给一张已经在玩的卡中途打开它，之前没包标签的指令在完全重算时就不再执行，变量会对不上。

## 已知限制

- **有些预设的显示正则会吃掉状态栏。** 实测时当时在用的预设，在一条回复同时带它的两种面板块时，显示结果里会留下没闭合的代码围栏，后面的状态栏只剩纯文本，停在“状态栏未渲染”。去掉那两个块或换预设后正常。同层界面不受影响。
- **酒馆助手渲染深度较小时，旧楼状态栏不会渲染。** 这是酒馆助手的设置，不是卡的问题。
- **模型指令逐条生效，不是原子的。** 钱不够时扣款会被拒绝，但同一回复里“放进背包”仍可能成功；模型也能用 `max(0, …)` 绕过“不许透支”。界面里的购买按钮是原子提交，没有这个问题。
- `generate()` 走当前预设，预设自带的人称、文风和附加面板会影响剧情。界面按“带下划线或连字符的英文标签”过滤面板块，其他写法的面板可能漏出来。
