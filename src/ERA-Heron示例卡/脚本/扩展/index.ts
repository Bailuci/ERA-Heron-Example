/**
 * 《蜃湾异闻》卡片扩展脚本: ERA-Heron 的全部脚本能力都在这里注册.
 *
 * 全部用 util/era.ts 的 registerEra* 封装: 它会等 ERA 就绪, ERA 脚本被重载后在下一次
 * era:writeDone 自动补注册, 本脚本卸载时自动注销.
 *
 * 重要约束: 钩子、工具、公式函数、条目过滤器都必须是同步纯函数, 只读 ctx.
 * 历史楼层会被反复重算, 随机数只用 ctx.random(), 三角函数只用 ctx.math, 结果才能逐位一致.
 * 不要在 era:writeDone 里回写变量.
 */
import {
  registerEraEntryFilter,
  registerEraExprFn,
  registerEraHook,
  registerEraSchema,
  registerEraTool,
} from '@util/era';
import { Schema } from '../../schema';
import {
  attributeModifier,
  COIN_STEP_LIMIT,
  decideDynamicEntry,
  FAVOR_STEP_LIMIT,
  OMEN_ENTER,
  OMEN_LEAVE,
  REEF_FLOOD_TIDE,
  REEF_TIDE,
  SHORE_LOOT,
  TIDE_PERIOD,
  tideAt,
} from '../../共享/规则';

const WEATHER = {
  平静期: [
    ['晴', 4],
    ['薄雾', 4],
    ['细雨', 2],
    ['大雾', 1],
    ['风暴', 1],
  ],
  异变期: [
    ['晴', 1],
    ['薄雾', 3],
    ['细雨', 2],
    ['大雾', 5],
    ['风暴', 2],
  ],
} as const;

/** 按权重抽取一项; random() 返回 [0, 1) */
function pickWeighted<T>(entries: readonly (readonly [T, number])[], random: () => number): T {
  const total = entries.reduce((sum, [, weight]) => sum + weight, 0);
  let roll = random() * total;
  for (const [value, weight] of entries) {
    roll -= weight;
    if (roll < 0) {
      return value;
    }
  }
  return entries[entries.length - 1][0];
}

const absoluteHour = (time: any): number => Number(time.天) * 24 + Number(time.时);
const dayOf = (hour: number): number => Math.floor(hour / 24);

function addStatus(stat: any, tag: string) {
  const list: string[] = Array.isArray(stat.主角.状态) ? stat.主角.状态 : [];
  stat.主角.状态 = list.includes(tag) ? list : [...list, tag];
}
function removeStatus(stat: any, tag: string) {
  if (Array.isArray(stat.主角.状态)) {
    stat.主角.状态 = stat.主角.状态.filter((item: string) => item !== tag);
  }
}

/** after 钩子: 时间进位以及一切由时间推出的派生状态 */
function advanceWorld(ctx: Era.AfterApplyContext) {
  const stat = ctx.stat as any;
  const { 世界: world, 时间: time, 主角: hero } = stat;
  if (!world || !time || !hero) {
    return;
  }

  // 1. 时辰进位
  while (time.时 >= 24) {
    time.时 -= 24;
    time.天 += 1;
  }
  const now = absoluteHour(time);
  // 用“上次结算到的时刻”算经过时间: 玩家楼里的规划指令不触发钩子, 用 old_stat 会漏掉那部分时间
  const settled = typeof time.已结算 === 'number' && time.已结算 >= 0 ? time.已结算 : now;
  const elapsed = Math.max(0, now - settled);
  time.已结算 = now;

  // 2. 换日抽天气. 随机数来自 ctx.random(): 按本楼 MK 取种子, 重算时结果相同
  if (elapsed > 0 && dayOf(settled) !== dayOf(now)) {
    world.天气 = pickWeighted(WEATHER[world.阶段 as keyof typeof WEATHER] ?? WEATHER.平静期, ctx.random);
  }

  // 3. 灯油与雾兆: 逐小时结算. 按“本楼开始时”提灯是否点着计费:
  // 界面按钮的写入挂在同一楼上, 若按楼末的开关算, 点灯或熄灯会改写已经过去的时间 (例如熄灯把灯油退回来).
  // 因此开关从下一楼起生效.
  const lit_at_start = (ctx.old_stat as any)?.主角?.提灯?.点亮 ?? hero.提灯?.点亮;
  for (let hour = settled + 1; hour <= now; hour++) {
    const lit = !!lit_at_start && hero.提灯?.油量 > 0;
    const of_day = hour % 24;
    const night = of_day >= 19 || of_day < 5;
    if (night && !lit) {
      world.雾兆 += 2;
    } else if (!night) {
      world.雾兆 -= 2;
    }
    if (lit) {
      hero.提灯.油量 = Math.max(0, hero.提灯.油量 - 4);
    }
  }
  if (hero.提灯 && hero.提灯.油量 <= 0) {
    hero.提灯.点亮 = false;
  }
  world.雾兆 = _.clamp(world.雾兆, 0, 100);

  // 4. 时段、潮位、潮况
  const of_day = now % 24;
  world.时段 = of_day >= 5 && of_day < 8 ? '清晨' : of_day >= 8 && of_day < 17 ? '白天' : of_day >= 17 && of_day < 19 ? '黄昏' : '深夜';
  const phase_angle = (now / TIDE_PERIOD) * 2 * ctx.math.PI;
  const tide = tideAt(now, ctx.math);
  world.潮位 = tide;
  world.潮况 = tide >= 0.8 ? '高潮' : tide <= -0.8 ? '低潮' : ctx.math.cos(phase_angle) > 0 ? '涨潮' : '退潮';

  // 5. 阶段切换 (滞回): 条目过滤器随后按新阶段选择世界书条目
  if (world.雾兆 >= OMEN_ENTER) {
    world.阶段 = '异变期';
  } else if (world.雾兆 <= OMEN_LEAVE) {
    world.阶段 = '平静期';
  }

  // 6. 涨潮时还留在礁上, 被迫撤回鱼市
  if (world.区域 === '沉钟礁' && tide > REEF_FLOOD_TIDE) {
    world.区域 = '鱼市';
    addStatus(stat, '湿冷');
  }

  // 7. 升级与上限
  while (hero.等级 < 20 && hero.历练 >= hero.等级 * 30) {
    hero.历练 -= hero.等级 * 30;
    hero.等级 += 1;
    hero.生命 += 10;
    hero.心力 += 5;
  }
  hero.生命上限 = 60 + hero.等级 * 10;
  hero.心力上限 = 40 + hero.等级 * 5;
  hero.生命 = _.clamp(hero.生命, 0, hero.生命上限);
  hero.心力 = _.clamp(hero.心力, 0, hero.心力上限);
  if (hero.生命 <= hero.生命上限 * 0.25) {
    addStatus(stat, '重伤');
  } else {
    removeStatus(stat, '重伤');
  }

  // 8. 用光的非信物物品从背包移除 (模型常写 "-=1" 而忘了删除)
  for (const [name, item] of Object.entries<any>(stat.背包 ?? {})) {
    if (!name.startsWith('$') && item?.数量 === 0 && item.类别 !== '信物') {
      delete stat.背包[name];
    }
  }

  // 9. 任务达标: 进行中 → 可领取 (领赏由界面用幂等键提交)
  for (const quest of Object.values<any>(stat.任务 ?? {})) {
    if (quest?.状态 === '进行中' && quest.进度 >= quest.目标) {
      quest.状态 = '可领取';
    }
  }
}

/**
 * before 钩子: 单条指令限幅, 演示“执行前改写指令”及 2.0.4 新增的 command.origin 来源识别.
 * 它不是反作弊: 同一回复里重复写多条仍会累加, $expr 也不处理.
 * 利用 command.origin !== 'api' 只限制非旁路写入 (模型正文、工具、钩子), 界面通过 Era.commit/applyText 提交的合法数值不会被误压.
 */
function limitSwings(ctx: Era.BeforeApplyContext) {
  const old = ctx.old_stat as any;
  /** 把一次修改限制在 [-down, +up] 之内 */
  const limit = (value: unknown, current: number | undefined, up: number, down: number): unknown => {
    if (typeof value === 'string') {
      const match = value.trim().match(/^([+-])=\s*([+-]?\d+(?:\.\d+)?)$/);
      if (!match) {
        return value;
      }
      const delta = (match[1] === '+' ? 1 : -1) * Number(match[2]);
      const clamped = _.clamp(delta, -down, up);
      return clamped === delta ? value : `+=${clamped}`;
    }
    if (typeof value === 'number' && typeof current === 'number') {
      return current + _.clamp(value - current, -down, up);
    }
    return value;
  };
  // 铜钱只限制收入 (支出由结构的“不能透支”把关); 好感两个方向都限制
  const coin = (value: unknown) => limit(value, old?.主角?.铜钱, COIN_STEP_LIMIT, Number.MAX_SAFE_INTEGER);
  const favor = (name: string, value: unknown) =>
    limit(value, old?.人物?.[name]?.好感, FAVOR_STEP_LIMIT, FAVOR_STEP_LIMIT);

  for (const command of ctx.commands) {
    // 2.0.4: 界面按钮的旁路写入 origin === 'api', 不受模型单回合涨幅限幅影响
    if (command.origin === 'api') {
      continue;
    }
    if (command.type === 'edit') {
      for (const block of command.data) {
        if (block?.主角?.铜钱 !== undefined) {
          block.主角.铜钱 = coin(block.主角.铜钱);
        }
        for (const [name, person] of Object.entries<any>(block?.人物 ?? {})) {
          if (person?.好感 !== undefined) {
            person.好感 = favor(name, person.好感);
          }
        }
      }
    } else if (command.type === 'patch') {
      for (const operation of command.data.flat()) {
        const path = String(operation?.path ?? '')
          .replace(/^\//, '')
          .split(/[/.]/);
        const person = path[0] === '人物' && path[2] === '好感' ? path[1] : null;
        const is_coin = path[0] === '主角' && path[1] === '铜钱';
        if (!person && !is_coin) {
          continue;
        }
        if (String(operation.op ?? '').toLowerCase() === 'delta') {
          const delta = Number(String(operation.value).replace(/^\+=/, ''));
          if (Number.isFinite(delta)) {
            operation.value = person
              ? _.clamp(delta, -FAVOR_STEP_LIMIT, FAVOR_STEP_LIMIT)
              : Math.min(delta, COIN_STEP_LIMIT);
          }
        } else if (typeof operation.value === 'number') {
          operation.value = person ? favor(person, operation.value) : coin(operation.value);
        }
      }
    }
  }
}

const rollDie = (random: () => number, sides: number) => 1 + Math.floor(random() * sides);

function registerTools() {
  registerEraTool('检定', {
    description: '结果有悬念且失败有后果的行动, 掷 d20 结算身手、潮感或口才',
    parameters: z.object({
      项目: z.enum(['身手', '潮感', '口才']).describe('身手: 攀爬、搏斗、潜行; 潮感: 辨雾认声看潮; 口才: 说服套话'),
      难度: z.number().int().min(5).max(25).describe('容易 8, 一般 12, 困难 16'),
      事由: z.string().describe('一句话说明在做什么'),
      风险: z.enum(['无', '生命', '心力']).optional().describe('失败时会损失什么'),
    }),
    version: 1,
    handler(args: any, ctx) {
      const { 项目, 难度, 事由, 风险 = '无' } = args;
      const stat = ctx.stat as any;
      const hero = stat.主角;
      const 骰点 = rollDie(ctx.random, 20);
      const 加值 = attributeModifier(hero[项目]);
      const 灯光 = 项目 === '潮感' && hero.提灯?.点亮 ? 2 : 0;
      const 状态修正 = hero.状态?.includes('寒颤') ? -2 : 0;
      const 合计 = 骰点 + 加值 + 灯光 + 状态修正;
      const success = 骰点 === 20 || (骰点 !== 1 && 合计 >= 难度);
      const operations: any[] = [{ edit: { 主角: { 历练: `+=${success ? 8 : 3}` } } }];
      let 损失 = 0;
      if (!success && 风险 !== '无') {
        损失 = 2 + rollDie(ctx.random, 6);
        operations.push({ edit: { 主角: { [风险]: `-=${损失}` } } });
      }
      if (!success && stat.世界?.阶段 === '异变期') {
        operations.push({ edit: { 世界: { 雾兆: '+=6' } } });
      }
      return {
        operations,
        result: {
          事由,
          项目,
          难度,
          骰点,
          加值,
          灯光,
          状态修正,
          合计,
          结果: 骰点 === 20 ? '大成功' : success ? '成功' : '失败',
          ...(损失 ? { 损失: `${风险} -${损失}` } : {}),
        },
      };
    },
  });

  registerEraTool('赶海', {
    description: '在低潮露出的沉钟礁上拾回潮物, 由程序决定拾到什么',
    parameters: z.object({ 用时: z.number().int().min(1).max(3).optional().describe('花几个小时, 默认 2') }),
    version: 1,
    handler(args: any, ctx) {
      const hours = args.用时 ?? 2;
      const stat = ctx.stat as any;
      if (stat.世界?.区域 !== '沉钟礁') {
        throw new Error('只有身在沉钟礁才能赶海');
      }
      // 世界.潮位 由 after 钩子在整楼结束后才更新, 同一楼里先前的指令可能已经推进了时间, 所以按当前时刻现算
      const tide = tideAt(Number(stat.时间.天) * 24 + Number(stat.时间.时), ctx.math);
      if (!(tide <= REEF_TIDE)) {
        throw new Error(`潮位 ${tide} 太高, 礁盘还没露出来`);
      }
      const count = rollDie(ctx.random, 2) + (hours - 1) + (attributeModifier(stat.主角.潮感) >= 2 ? 1 : 0);
      const found: Record<string, { 数量: number; 类别: string; 备注: string }> = {};
      for (let i = 0; i < count; i++) {
        const item = pickWeighted(
          SHORE_LOOT.map(loot => [loot, loot.weight] as const),
          ctx.random,
        );
        found[item.name] ??= { 数量: 0, 类别: item.category, 备注: item.note };
        found[item.name].数量 += 1;
      }
      const operations: any[] = [];
      for (const [name, item] of Object.entries(found)) {
        // 已有的物品只加数量; 新物品插入, 缺的字段由 背包.$template 补齐
        operations.push(
          stat.背包?.[name] ? { edit: { 背包: { [name]: { 数量: `+=${item.数量}` } } } } : { insert: { 背包: { [name]: item } } },
        );
      }
      operations.push({ edit: { 时间: { 时: `+=${hours}` }, 世界: { 雾兆: `+=${stat.世界.阶段 === '异变期' ? 6 : 3}` } } });
      const relics = Object.values(found)
        .filter(item => item.类别 === '回潮物')
        .reduce((sum, item) => sum + item.数量, 0);
      if (relics > 0 && stat.任务?.退潮拾遗?.状态 === '进行中') {
        operations.push({ edit: { 任务: { 退潮拾遗: { 进度: `+=${relics}` } } } });
      }
      return {
        operations,
        result: { 用时: hours, 潮位: tide, 收获: Object.entries(found).map(([name, item]) => `${name}×${item.数量}`) },
      };
    },
  });
}

function registerAll() {
  registerEraSchema(Schema);
  registerEraHook('before', '蜃湾.单回合限额', limitSwings);
  registerEraHook('after', '蜃湾.时间与潮汐', advanceWorld);
  registerTools();
  // 自定义公式函数: 模型可以在 $expr 里直接写 加值(主角.身手)
  registerEraExprFn('加值', attributeModifier, {
    params: 1,
    description: '属性加值 = 向下取整((属性 - 10) / 2), 用于自定义检定与伤害公式',
    version: 1,
  });
  // 原生聊天 (酒馆发送按钮、滑动、/trigger) 与分步更新、正文前规划走这个过滤器;
  // 同层界面用 generate() 发起回合: ERA 2.0.8 起同样运行这个过滤器; 更早的版本不运行, 前端调用同一个 decideDynamicEntry 注入
  registerEraEntryFilter('蜃湾.区域与阶段', (entry, ctx) => decideDynamicEntry(String(entry.name ?? ''), ctx.stat));
}

$(() => {
  errorCatched(registerAll)();
});
