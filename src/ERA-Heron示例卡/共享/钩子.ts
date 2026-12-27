/**
 * 《蜃湾异闻》的更新钩子: 一个前置钩子 (人名归一) 和全卡唯一的后置钩子 (结算).
 *
 * 规矩:
 * - 同步纯函数, 只依赖 ctx. 随机数用 ctx.random(), 三角函数用 ctx.math, 不调酒馆接口, 不用 Math.random / Date.now.
 *   历史楼层会被反复重算, 同样的输入必须得到同样的结果. tests/规则.test.cjs 专门验证这一点.
 * - 后置钩子只注册一个, 各条规则在 settleFloor 里按固定顺序执行. 多个钩子的先后难以看清, 也难以测试.
 * - “上次结算到哪”记在 _ledger 里, 不和 old_stat 比. old_stat 只是本楼开始前的样子, 玩家楼里的规划改过时间时会漏算.
 * - 每回合限幅、按等级推算上限、用光的物品移除不写在这里, 见 index.yaml 的角色卡变量 ERA字段规则.
 *   同一个字段不要两边都限.
 */
import { OMEN_ENTER, OMEN_LEAVE, PERSON_ALIASES, pickWeighted, REEF_FLOOD_TIDE, TIDE_PERIOD, tideAt } from './规则';

type AfterContext = Pick<Era.AfterApplyContext, 'stat' | 'old_stat' | 'changedBy' | 'random' | 'math'>;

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

/**
 * 由系统维护、模型不该直接改的位置. 模型写了就退回本楼开始时的值.
 * 时段、潮位、潮况不用列: 下面每楼都重新算, 写了也会被盖掉. 上限由字段规则推算, 也不用列.
 */
export const GUARDED_PATHS = ['世界.天气', '世界.阶段', '主角.等级', '时间.休整日'] as const;

/** 一次最多补算多少小时: 剧情一下跳过很久时, 更早的部分不再逐小时结算 */
export const CATCH_UP_HOURS_MAX = 31 * 24;

const absoluteHour = (time: any): number => Number(time.天) * 24 + Number(time.时);
const dayOf = (hour: number): number => Math.floor(hour / 24);

/** 变量是否已经初始化. 开场白的 <VariableInsert> 执行之前什么都不做 */
export const ready = (stat: any): boolean =>
  _.isPlainObject(stat?.世界) &&
  _.isPlainObject(stat?.主角) &&
  Number.isFinite(stat?.时间?.天) &&
  Number.isFinite(stat?.时间?.时);

function addStatus(hero: any, tag: string) {
  const list: string[] = Array.isArray(hero.状态) ? hero.状态 : [];
  hero.状态 = list.includes(tag) ? list : [...list, tag];
}
function removeStatus(hero: any, tag: string) {
  if (Array.isArray(hero.状态)) {
    hero.状态 = hero.状态.filter((item: string) => item !== tag);
  }
}

/** 等级变了几级, 上限就跟着变几级. 公式和 ERA字段规则 里的一致, 钩子之后字段规则还会再核对一遍 */
function shiftCaps(hero: any, levels: number) {
  hero.生命上限 += levels * 10;
  hero.心力上限 += levels * 5;
}

/** 守护字段: 只退回模型写的. 界面按钮 (api) 和工具 (tool) 也改过的不动, 开场白里的初始值也不动 */
function restoreGuarded({ stat, old_stat, changedBy }: AfterContext) {
  const claimed = stat.主角.等级;
  for (const path of GUARDED_PATHS) {
    const before = _.get(old_stat, path);
    const by = changedBy(path);
    if (before === undefined || !by.includes('text') || by.includes('api') || by.includes('tool')) {
      continue;
    }
    _.set(stat, path, before);
  }
  // 字段规则在钩子之前已经按模型写的等级算过上限, 等级退回时上限也要退回
  shiftCaps(stat.主角, stat.主角.等级 - claimed);
}

/** 时辰进位、天气、灯油、雾兆、潮位与阶段 */
function settleTime({ stat, random, math }: AfterContext, notes: string[]) {
  const { 世界: world, 时间: time, 主角: hero, _ledger: ledger } = stat;

  // 1. 时辰进位
  while (time.时 >= 24) {
    time.时 -= 24;
    time.天 += 1;
  }
  // 2. 经过了多久: 和账本里“上次结算到的时刻”比, 算完写回. 时间倒退时只对齐, 不补算
  const now = absoluteHour(time);
  const settled = Number.isFinite(ledger.已结算) && ledger.已结算 >= 0 ? ledger.已结算 : now;
  ledger.已结算 = now;

  // 3. 换日抽天气. ctx.random() 按本楼的 MK 取种子, 重算时结果相同
  if (now > settled && dayOf(settled) !== dayOf(now)) {
    world.天气 = pickWeighted(WEATHER[world.阶段 as keyof typeof WEATHER] ?? WEATHER.平静期, random);
    notes.push(`第 ${time.天} 天到了, 天气转为${world.天气}`);
  }

  // 4. 灯油与雾兆: 逐小时结算, 按上次结算时灯是否点着计费.
  // 界面按钮的写入挂在同一楼上, 若按楼末的开关算, 点灯或熄灯会改写已经过去的时间 (例如熄灯把灯油退回来)
  const lamp = hero.提灯;
  const had_oil = lamp?.油量 > 0;
  for (let hour = Math.max(settled, now - CATCH_UP_HOURS_MAX) + 1; hour <= now; hour++) {
    const lit = !!ledger.点灯 && lamp?.油量 > 0;
    const of_day = hour % 24;
    const night = of_day >= 19 || of_day < 5;
    if (night && !lit) {
      world.雾兆 += 2;
    } else if (!night) {
      world.雾兆 -= 2;
    }
    if (lit) {
      lamp.油量 = Math.max(0, lamp.油量 - 4);
    }
  }
  if (lamp && lamp.油量 <= 0) {
    if (had_oil && ledger.点灯) {
      notes.push('提灯的油烧尽, 灯灭了');
    }
    lamp.点亮 = false;
  }
  ledger.点灯 = !!lamp?.点亮;
  world.雾兆 = _.clamp(world.雾兆, 0, 100);

  // 5. 时段、潮位、潮况
  const of_day = now % 24;
  world.时段 =
    of_day >= 5 && of_day < 8
      ? '清晨'
      : of_day >= 8 && of_day < 17
        ? '白天'
        : of_day >= 17 && of_day < 19
          ? '黄昏'
          : '深夜';
  const phase_angle = (now / TIDE_PERIOD) * 2 * math.PI;
  world.潮位 = tideAt(now, math);
  world.潮况 = world.潮位 >= 0.8 ? '高潮' : world.潮位 <= -0.8 ? '低潮' : math.cos(phase_angle) > 0 ? '涨潮' : '退潮';

  // 6. 阶段切换 (滞回): 条目过滤器随后按新阶段选择世界书条目
  if (world.雾兆 >= OMEN_ENTER && world.阶段 !== '异变期') {
    world.阶段 = '异变期';
    notes.push('雾兆升高, 蜃湾进入异变期');
  } else if (world.雾兆 <= OMEN_LEAVE && world.阶段 !== '平静期') {
    world.阶段 = '平静期';
    notes.push('雾兆回落, 蜃湾恢复平静');
  }

  // 7. 涨潮时还留在礁上, 被迫撤回鱼市
  if (world.区域 === '沉钟礁' && world.潮位 > REEF_FLOOD_TIDE) {
    world.区域 = '鱼市';
    addStatus(hero, '湿冷');
    notes.push('潮水漫过沉钟礁, 主角被赶回鱼市, 身上湿冷');
  }
}

/** 升级, 并把生命、心力压回上限之内 */
function settleHero({ stat }: AfterContext, notes: string[]) {
  const hero = stat.主角;
  while (hero.等级 < 20 && hero.历练 >= hero.等级 * 30) {
    hero.历练 -= hero.等级 * 30;
    hero.等级 += 1;
    shiftCaps(hero, 1);
    hero.生命 += 10;
    hero.心力 += 5;
    notes.push(`主角升到 ${hero.等级} 级`);
  }
  hero.生命 = _.clamp(hero.生命, 0, hero.生命上限);
  hero.心力 = _.clamp(hero.心力, 0, hero.心力上限);
  if (hero.生命 <= hero.生命上限 * 0.25) {
    addStatus(hero, '重伤');
  } else {
    removeStatus(hero, '重伤');
  }
}

/** 模型改了某人的好感, 就是打过交道了 (模型常忘了写 见过). 只认模型写的, 界面与工具的改动不算 */
function markMet({ stat, old_stat, changedBy }: AfterContext) {
  for (const [name, person] of Object.entries<any>(stat.人物 ?? {})) {
    if (old_stat?.人物?.[name] && !person.见过 && changedBy(['人物', name, '好感']).includes('text')) {
      person.见过 = true;
    }
  }
}

/** 任务达标: 进行中 → 可领取 (领赏由界面用幂等键提交) */
function settleQuests({ stat }: AfterContext, notes: string[]) {
  for (const [name, quest] of Object.entries<any>(stat.任务 ?? {})) {
    if (quest?.状态 === '进行中' && quest.进度 >= quest.目标) {
      quest.状态 = '可领取';
      notes.push(`任务“${name}”已达成, 可以去领赏`);
    }
  }
}

/** 全卡唯一的后置钩子. 顺序固定: 先退回不该改的, 再按时间结算, 最后处理由此带来的变化 */
export function settleFloor(ctx: AfterContext): void {
  const { stat } = ctx;
  if (!ready(stat)) {
    return;
  }
  stat._ledger = _.isPlainObject(stat._ledger) ? stat._ledger : {};
  const notes: string[] = [];

  restoreGuarded(ctx);
  settleTime(ctx, notes);
  settleHero(ctx, notes);
  markMet(ctx);
  settleQuests(ctx, notes);

  // 这一楼里系统结算了什么. 正文写完之后才结算, 剧情模型还不知道, 由条目过滤器在下一回合告诉它
  stat._ledger.本回合 = notes;
}

/**
 * 前置钩子: 执行之前改写指令, 把人名的简称归一成变量里的名字.
 * 变量里已经有叫这个名字的人时不动, 免得改错对象.
 */
export function normalizeNames(ctx: Pick<Era.BeforeApplyContext, 'old_stat' | 'commands'>): void {
  const known = (ctx.old_stat as any)?.人物 ?? {};
  const fullName = (name: string): string => (known[name] === undefined ? (PERSON_ALIASES[name] ?? name) : name);
  const fixPath = (path: unknown): unknown =>
    typeof path === 'string'
      ? path.replace(/^(\/?人物[/.])([^/.]+)/, (_all, head: string, name: string) => head + fullName(name))
      : path;

  for (const command of ctx.commands) {
    if (command.type === 'patch') {
      for (const operation of command.data.flat()) {
        operation.path = fixPath(operation.path);
        if (operation.from !== undefined) {
          operation.from = fixPath(operation.from);
        }
      }
      continue;
    }
    if (command.type === 'call') {
      continue;
    }
    for (const block of command.data) {
      if (!_.isPlainObject(block?.人物)) {
        continue;
      }
      const people: Record<string, any> = {};
      for (const [name, value] of Object.entries<any>(block.人物)) {
        const target = fullName(name);
        // 同一条指令里简称和全名都写了: 合在一起
        people[target] =
          _.isPlainObject(people[target]) && _.isPlainObject(value) ? { ...people[target], ...value } : value;
      }
      block.人物 = people;
    }
  }
}
