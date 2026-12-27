/* eslint-disable @typescript-eslint/no-require-imports, import-x/no-nodejs-modules -- 在 Node 里运行的 CommonJS 测试 */
// 钩子与条目过滤器的测试. 前半是直接调用纯函数, 后半用 ERA-Heron 的假聊天跑真实的同步与重算.
// 运行: pnpm test, 或 node --test tests/规则.test.cjs
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { card, config, eraChat, mulberry32, openingVars } = require('./helpers.cjs');

const { settleFloor, normalizeNames } = card('共享/钩子.ts');
const { CARRIER, decideDynamicEntry, isDynamicEntry } = card('共享/条目.ts');
const { Schema } = card('schema.ts');

/** 直接调用后置钩子. by: { '路径': ['text'] }, 没写的位置算作没人改过 */
function settle(stat, { old_stat = structuredClone(stat), by = {}, seed = 1 } = {}) {
  const changedBy = path => by[Array.isArray(path) ? path.join('.') : path] ?? [];
  settleFloor({ stat, old_stat, changedBy, random: mulberry32(seed), math: Math });
  return stat;
}

// ---------------------------------------------------------------- 变量

test('开场: 初始变量符合结构, 账本从开场的时刻记起', () => {
  for (const index of [0, 1]) {
    const vars = openingVars(index);
    const parsed = Schema.safeParse(vars);
    assert.equal(parsed.success, true, parsed.error?.message);
    assert.deepEqual(Schema.parse(parsed.data), parsed.data, '结构要幂等');
    assert.equal(vars._ledger.已结算, vars.时间.天 * 24 + vars.时间.时);
    assert.equal(vars._ledger.点灯, vars.主角.提灯.点亮);
  }
});

// ---------------------------------------------------------------- 后置钩子

test('钩子: 变量还没初始化时什么也不做', () => {
  assert.deepEqual(settle({}), {});
});

test('钩子: 按账本补算时间, 灯油按上次结算时的开关计费', () => {
  // 开场二: 第 3 天 23 时, 灯点着, 油 12
  const stat = openingVars(1);
  stat.时间.时 += 2;
  settle(stat, { old_stat: {} }); // old_stat 里没有时间也不影响
  assert.deepEqual([stat.时间.天, stat.时间.时], [4, 1]);
  assert.equal(stat.主角.提灯.油量, 4);
  assert.equal(stat._ledger.已结算, 4 * 24 + 1);

  // 这一楼里熄了灯: 已经过去的两小时照样烧油, 从下一楼起才不烧
  stat.时间.时 += 1;
  stat.主角.提灯.点亮 = false;
  settle(stat);
  assert.equal(stat.主角.提灯.油量, 0);
  assert.equal(stat._ledger.点灯, false);
  assert.ok(stat._ledger.本回合.some(note => note.includes('灯灭了')));
});

test('钩子: 时间倒退时只对齐账本, 不补算', () => {
  const stat = openingVars(0);
  stat.时间.时 = 9;
  const { 雾兆 } = stat.世界;
  settle(stat);
  assert.equal(stat.世界.雾兆, 雾兆);
  assert.equal(stat._ledger.已结算, 24 + 9);
});

test('钩子: 模型改了系统维护的字段就退回, 上限跟着退回; 界面和工具改的放行', () => {
  const write = by => {
    const old_stat = openingVars(0);
    const stat = structuredClone(old_stat);
    Object.assign(stat.世界, { 天气: '风暴', 阶段: '异变期', 雾兆: 45 });
    Object.assign(stat.主角, { 等级: 5, 生命上限: 110, 心力上限: 65, 生命: 100 });
    stat.时间.休整日 = 1;
    const paths = ['世界.天气', '世界.阶段', '主角.等级', '时间.休整日'];
    return settle(stat, { old_stat, by: Object.fromEntries(paths.map(path => [path, by])) });
  };
  const byText = write(['text']);
  assert.deepEqual([byText.世界.天气, byText.世界.阶段, byText.时间.休整日], ['薄雾', '平静期', 0]);
  assert.deepEqual([byText.主角.等级, byText.主角.生命上限, byText.主角.心力上限], [1, 70, 45]);
  assert.equal(byText.主角.生命, 70, '生命要压回退回之后的上限');

  for (const by of [['api'], ['text', 'api'], ['tool']]) {
    const stat = write(by);
    assert.deepEqual([stat.世界.天气, stat.主角.等级, stat.时间.休整日], ['风暴', 5, 1]);
  }
});

test('钩子: 开场白写入的初始值不算乱改', () => {
  const stat = openingVars(1);
  settle(stat, { old_stat: {}, by: { '世界.天气': ['text'], '世界.阶段': ['text'], '主角.等级': ['text'] } });
  assert.deepEqual([stat.世界.天气, stat.世界.阶段, stat.主角.等级], ['大雾', '异变期', 1]);
});

test('钩子: 本楼结算出的事记进账本, 下一楼覆盖', () => {
  const stat = openingVars(0);
  stat.主角.历练 = 30;
  stat.任务.落脚处.进度 = 1;
  settle(stat);
  assert.deepEqual(stat._ledger.本回合, ['主角升到 2 级', '任务“落脚处”已达成, 可以去领赏']);
  settle(stat);
  assert.deepEqual(stat._ledger.本回合, []);
});

test('钩子: 同样的输入重算, 结果相同', () => {
  const run = () => {
    const stat = openingVars(0);
    stat.时间.时 += 30;
    return settle(stat, { seed: 7 });
  };
  assert.deepEqual(run(), run());
});

test('前置钩子: 人名简称归一, 同一条指令里的简称和全名合并', () => {
  const old_stat = openingVars(0);
  const commands = [
    { type: 'edit', data: [{ 人物: { 阿满: { 好感: '+=3' }, 苏阿满: { 印象: '肯帮忙' } } }] },
    { type: 'patch', data: [[{ op: 'replace', path: '/人物/崔伯/所在', value: '鱼市' }]] },
  ];
  normalizeNames({ old_stat, commands });
  assert.deepEqual(commands[0].data[0].人物, { 苏阿满: { 好感: '+=3', 印象: '肯帮忙' } });
  assert.equal(commands[1].data[0][0].path, '/人物/崔望潮/所在');
});

// ---------------------------------------------------------------- 条目过滤器

const ENTRIES = config.条目.flatMap(folder => folder.条目 ?? [folder]);
const decide = (name, ctx, extraUpdate = true) =>
  decideDynamicEntry(name, { stat: openingVars(0), text: '', ...ctx }, { extraUpdate });

test('过滤器: 载体条目在 index.yaml 里都有, 都关着, 没有黏性与冷却', () => {
  for (const name of Object.values(CARRIER)) {
    assert.ok(
      ENTRIES.some(entry => entry.名称 === name),
      `index.yaml 里没有“${name}”`,
    );
  }
  for (const entry of ENTRIES.filter(item => isDynamicEntry(item.名称))) {
    assert.equal(entry.启用, false, `${entry.名称} 在文件里要关着`);
    assert.equal(entry.特殊效果?.黏性 ?? entry.特殊效果?.冷却 ?? null, null, `${entry.名称} 不能设黏性与冷却`);
  }
});

test('过滤器: 按 purpose 分流', () => {
  const sent = (name, purpose, extraUpdate) => decide(name, { purpose }, extraUpdate) !== false;
  const table = (name, extraUpdate) => ['main', 'extra', 'plan'].map(purpose => sent(name, purpose, extraUpdate));
  assert.deepEqual(table(CARRIER.现状, true), [true, false, false]);
  assert.deepEqual(table(CARRIER.人物, true), [true, true, false]);
  assert.deepEqual(table(CARRIER.提醒, true), [false, true, false]);
  // 分步更新关着: 剧情模型自己写指令, 更新提醒发给它
  assert.deepEqual(table(CARRIER.提醒, false), [true, true, false]);
  assert.notEqual(decide(CARRIER.人物, { purpose: 'main' }), decide(CARRIER.人物, { purpose: 'extra' }));
});

test('过滤器: 在场、提到、其他人分得开, 指令块里的名字不算提到', () => {
  const people = text => decide(CARRIER.人物, { purpose: 'main', text });
  const opening = '<VariableInsert>{"人物":{"崔望潮":{},"季问渠":{}}}</VariableInsert>';
  assert.match(people(opening), /- 苏阿满 \(在场\)/);
  assert.match(people(opening), /- 其他人: 崔望潮 .*季问渠/);
  assert.match(people('远处有人喊崔伯'), /- 崔望潮 \(不在场, 人在灯塔岬\)/);
});

test('过滤器: 剧情现状带上刚结算的事, 更新提醒给出标签下标', () => {
  const stat = openingVars(0);
  stat._ledger.本回合 = ['主角升到 2 级'];
  stat.主角.状态 = ['寒颤', '湿冷'];
  assert.match(decide(CARRIER.现状, { stat, purpose: 'main' }), /要接上:\n- 主角升到 2 级/);
  assert.match(decide(CARRIER.提醒, { stat, purpose: 'extra' }), /0 寒颤、1 湿冷/);
});

test('过滤器: 区域与阶段二选一; 变量没初始化时不表态', () => {
  assert.equal(decide('[区域:鱼市] 鱼市 [era_both]', {}), true);
  assert.equal(decide('[区域:沉钟礁] 沉钟礁 [era_both]', {}), false);
  assert.equal(decide('[阶段:异变期] 异变期 [era_both]', {}), false);
  assert.equal(decide('叙事与节奏', {}), undefined);
  for (const entry of ENTRIES) assert.equal(decide(entry.名称, { stat: {} }), undefined);
});

// ---------------------------------------------------------------- ERA 假聊天 (需要本机有 ERA-Heron 仓库)

const era = eraChat();
const NEED_ERA = { skip: !era && '找不到 ERA-Heron 仓库 (可用环境变量 ERA_HERON_DIR 指定)' };

/** 用卡里真正的结构、钩子、脚本设置和字段规则建一个假聊天, 第 0 楼是开场白 */
async function startChat(opening) {
  const helper = config.扩展字段.酒馆助手;
  const data = helper.脚本库.find(script => script.名称 === 'ERA-Heron').数据;
  const env = era.create_chat({
    schema: Schema,
    settings: { 数组内保留对象: data.数组内保留对象, 宽松解析: data.宽松解析, 下划线只读: data.下划线只读 },
    character: { ERA字段规则: helper.变量.ERA字段规则 },
    before_hooks: [['蜃湾.人名归一', normalizeNames]],
    hooks: [['蜃湾.时间与潮汐', settleFloor, 0]],
  });
  env.send('assistant', `开场。\n<VariableInsert>${JSON.stringify(openingVars(opening))}</VariableInsert>`);
  await env.sync();
  return env;
}
async function reply(env, body) {
  env.send('user', '……');
  env.send('assistant', `正文。\n${body}`);
  await env.sync();
  return varsAt(env, env.chat.length - 1);
}
const edit = data => `<VariableEdit>${JSON.stringify(data)}</VariableEdit>`;
async function varsAt(env, index, host = env.host) {
  return era.plain((await host.load_src('api/vars_at').getVarsAt(index)).statWithoutMeta);
}
async function allFloors(env, host = env.host) {
  const floors = [];
  for (let i = 0; i < env.chat.length; i++) floors.push(JSON.stringify(await varsAt(env, i, host)));
  return floors;
}

test('ERA: 模型写不动账本和系统维护的字段; 界面写入放行', NEED_ERA, async () => {
  const env = await startChat(0);
  const stat = await reply(
    env,
    edit({
      _ledger: { 已结算: 0 },
      世界: { 天气: '风暴', 雾兆: '+=20' },
      主角: { 等级: 9 },
      时间: { 时: '+=1', 休整日: 1 },
      人物: { 阿满: { 好感: '+=30' } },
    }),
  );
  assert.equal(stat._ledger.已结算, 24 + 18);
  assert.equal(stat.世界.天气, '薄雾');
  assert.equal(stat.世界.雾兆, 38, '同一条指令里别的改动照常生效');
  assert.deepEqual([stat.主角.等级, stat.主角.生命上限, stat.时间.休整日], [1, 70, 0]);
  assert.deepEqual([stat.人物.苏阿满.好感, stat.人物.阿满], [10, undefined], '好感由字段规则限幅');

  const last = env.chat.length - 1;
  await env.push_op(last, { type: 'edit', data: { 时间: { 时: '+=8', 休整日: 1 } } });
  await env.sync();
  const rested = await varsAt(env, last);
  assert.deepEqual([rested.时间.天, rested.时间.时, rested.时间.休整日], [2, 2, 1]);
});

test('ERA: 逐楼结算、完全重算、从头重放, 每一楼的变量都相同', NEED_ERA, async () => {
  for (const opening of [0, 1]) {
    const env = await startChat(opening);
    for (let i = 1; i <= 8; i++) {
      await reply(
        env,
        edit({
          时间: { 时: `+=${i * 3}` },
          主角: { 历练: '+=20', 等级: 10 },
          世界: { 区域: i % 3 ? '沉钟礁' : '灯塔岬', 天气: '晴' },
        }),
      );
      if (i % 3 === 0) {
        await env.push_op(env.chat.length - 1, { type: 'edit', data: { 主角: { 提灯: { 点亮: true, 油量: 60 } } } });
        await env.sync();
      }
    }
    const first = await allFloors(env);
    assert.ok(JSON.parse(first.at(-1)).时间.天 > 4, '跨了好几天');

    await env.sync(true); // 完全重算
    assert.deepEqual(await allFloors(env), first);

    await env.replay(); // 没有任何历史的新环境, 按正文与旁路写入从头重放
    assert.deepEqual(await allFloors(env, env.replay_host()), first);
  }
});
