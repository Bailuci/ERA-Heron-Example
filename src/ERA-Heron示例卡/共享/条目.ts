/**
 * 动态条目: 按当前变量决定世界书条目发不发、发什么内容. 全部是同步纯函数.
 * 卡片扩展脚本把 decideDynamicEntry 注册成条目过滤器, 同层前端用同一个函数做预览.
 *
 * 返回值: false 不发; true 发原文 (文件里关着也发); 字符串 = 发, 并换成这段内容; undefined = 不表态, 按条目自己的开关.
 *
 * 载体条目: 世界书里关着的空条目, 内容由这里按变量拼好. 位置和顺序仍由世界书管, 脚本没加载时不会发出空壳.
 * 不要给它们设粘性与冷却: 主生成里带这两项的条目, 过滤器只能排除, 不能纳入.
 */
import { AREAS, PERSON_ALIASES, REEF_TIDE } from './规则';

export type FilterContext = {
  /** 目标楼的变量, 去掉了 $ 字段 */
  stat: any;
  /** 最近几楼的原文加本回合输入 */
  text?: string;
  /** main 剧情模型, extra 更新模型 (分步更新), plan 规划模型 (正文前规划) */
  purpose?: 'main' | 'extra' | 'plan';
};
export type FilterEnv = {
  /** 分步更新是否开着. 关着时剧情模型自己写变量指令, 更新提醒要发给它 */
  extraUpdate: boolean;
};

/**
 * 载体条目的名字, 与 index.yaml 一字不差. 标记是给 ERA 认的:
 * [era_update] 分步更新开着时只给更新模型, [era_both] 各个模型都给, 不带标记只给剧情模型
 */
export const CARRIER = {
  现状: '蜃湾-剧情现状',
  人物: '蜃湾-在场与提及人物 [era_both]',
  提醒: '蜃湾-更新提醒 [era_update]',
} as const;

const CARRIER_NAMES: readonly string[] = Object.values(CARRIER);
const TAGGED = /\[(?:区域:[^\]]+|阶段:[^\]]+|潮汐告示)\]/;

/** 由条目过滤器管的条目 (世界书文件里都是关着的) */
export const isDynamicEntry = (name: string): boolean => CARRIER_NAMES.includes(name.trim()) || TAGGED.test(name);

const ready = (stat: any): boolean => _.isPlainObject(stat?.世界) && _.isPlainObject(stat?.主角);

/** 拼出来是空的就不发 */
const carrier = (text: string): string | false => (text.trim() ? text : false);

// ---------------------------------------------------------------- 场景

type Scene = {
  /** 和主角在同一区域的人 */
  present: string[];
  /** 不在场、但最近的剧情里提到的人 */
  mentioned: string[];
  others: string[];
};

/** 指令块和 ERA 自己写的块. 开场白的 <VariableInsert> 里有全部人名, 不去掉的话第一回合人人都算“被提到” */
const ERA_BLOCKS = /<(era_data|era_extra|era_plan|variable(?:think|insert|edit|delete|patch))>[\s\S]*?<\/\1>/gi;

const namesOf = (name: string): string[] => [
  name,
  ...Object.keys(PERSON_ALIASES).filter(alias => PERSON_ALIASES[alias] === name),
];

/** 同一次组织提示词里, ERA 给每个条目传的是同一个 ctx 对象, 按它缓存, 场景只算一次 */
const scenes = new WeakMap<object, Scene>();

export function sceneOf(ctx: FilterContext): Scene {
  const hit = scenes.get(ctx);
  if (hit) {
    return hit;
  }
  const story = String(ctx.text ?? '').replace(ERA_BLOCKS, '');
  const scene: Scene = { present: [], mentioned: [], others: [] };
  for (const [name, person] of Object.entries<any>(ctx.stat?.人物 ?? {})) {
    if (person?.所在 === ctx.stat.世界.区域) {
      scene.present.push(name);
    } else if (namesOf(name).some(item => story.includes(item))) {
      scene.mentioned.push(name);
    } else {
      scene.others.push(name);
    }
  }
  scenes.set(ctx, scene);
  return scene;
}

// ---------------------------------------------------------------- 拼文字

const listOf = (items: string[], empty = '无') => items.join('、') || empty;

/** 剧情现状: 剧情模型写正文要用的变量. 时间、天气、潮位在潮汐告示牌里, 这里不重复 */
export function describeSituation(stat: any): string {
  const hero = stat.主角;
  const lamp = hero.提灯 ?? {};
  const bag = Object.entries<any>(stat.背包 ?? {}).map(([name, item]) => `${name}×${item.数量}`);
  const quests = Object.entries<any>(stat.任务 ?? {})
    .filter(([, quest]) => quest.状态 === '进行中' || quest.状态 === '可领取')
    .map(([name, quest]) => `- 任务“${name}” ${quest.状态} ${quest.进度}/${quest.目标}: ${quest.简述}`);
  const notes: string[] = stat._ledger?.本回合 ?? [];
  return [
    '<剧情现状>',
    `所在: ${stat.世界.区域}`,
    `主角: ${hero.身份} (出身${hero._出身}), ${hero.等级} 级; 生命 ${hero.生命}/${hero.生命上限}, 心力 ${hero.心力}/${hero.心力上限}; 身手 ${hero.身手}, 潮感 ${hero.潮感}, 口才 ${hero.口才}`,
    `状态: ${listOf(hero.状态 ?? [])}; 提灯${lamp.点亮 ? '点着' : '没点'}, 油量 ${lamp.油量 ?? 0}; 铜钱 ${hero.铜钱} 文`,
    `随身: ${listOf(bag)}`,
    ...quests,
    ...(notes.length ? ['上一回合结束时发生了这些事, 这一回合的正文要接上:', ...notes.map(note => `- ${note}`)] : []),
    '</剧情现状>',
  ].join('\n');
}

/** 给剧情模型: 在场和提到的人写全, 其余的人只留好感与所在 (关键词触发的人物设定要按好感解锁) */
export function describePeople(stat: any, scene: Scene): string {
  const line = (name: string, where: string) => {
    const person = stat.人物[name];
    const met = person.见过 ? `初见: ${person.初见 || '还没记'}` : '还没见过主角';
    return `- ${name} (${where}): 好感 ${person.好感}; ${person.印象}; ${met}`;
  };
  const lines = [
    ...scene.present.map(name => line(name, '在场')),
    ...scene.mentioned.map(name => line(name, `不在场, 人在${stat.人物[name].所在}`)),
  ];
  const others = scene.others.map(name => `${name} (好感 ${stat.人物[name].好感}, 人在${stat.人物[name].所在})`);
  if (others.length) {
    lines.push(`- 其他人: ${others.join('、')}`);
  }
  return lines.length ? ['<在场与提及的人>', ...lines, '</在场与提及的人>'].join('\n') : '';
}

/** 给更新模型: 全部变量它已经有了, 这里只点出这一轮该看谁、缺什么 */
export function describePeopleToUpdate(stat: any, scene: Scene): string {
  const names = [...scene.present, ...scene.mentioned];
  if (!names.length) {
    return '';
  }
  const lines = names.map(name => {
    const person = stat.人物[name];
    const missing = [person.见过 ? '' : '见过', person.初见 ? '' : '初见'].filter(Boolean);
    return `- ${name}${missing.length ? `: 这一轮若见到主角, 补上 ${missing.join('、')}` : ''}`;
  });
  return ['<这一轮可能要更新的人物>', ...lines, '</这一轮可能要更新的人物>'].join('\n');
}

/** 更新提醒: 写指令时容易写错的合法取值和下标 */
export function describeUpdateHints(stat: any): string {
  const statuses: string[] = stat.主角.状态 ?? [];
  const reef = stat.世界.潮位 <= REEF_TIDE ? '现在能去沉钟礁' : '现在去不了沉钟礁';
  return [
    '<更新提醒>',
    `世界.区域 只能写: ${AREAS.join('、')}. 主角现在在${stat.世界.区域}, ${reef}`,
    `人物只写全名: ${listOf(Object.keys(stat.人物 ?? {}))}`,
    `主角.状态 现有的标签和下标: ${listOf(statuses.map((tag, index) => `${index} ${tag}`))}`,
    `背包已有: ${listOf(Object.keys(stat.背包 ?? {}))}. 已有的只改数量, 没有的才插入`,
    '</更新提醒>',
  ].join('\n');
}

/** 潮汐告示牌 */
export function describeTideBoard(stat: any): string {
  const world = stat?.世界 ?? {};
  const time = stat?.时间 ?? {};
  const reef = typeof world.潮位 === 'number' && world.潮位 <= REEF_TIDE ? '露出, 可以下去' : '淹在水下';
  return [
    '<潮汐告示牌>',
    `第 ${time.天 ?? '?'} 天 ${time.时 ?? '?'} 时 (${world.时段 ?? '?'}), 天气${world.天气 ?? '?'}`,
    `潮位 ${world.潮位 ?? '?'} (${world.潮况 ?? '?'}), 沉钟礁礁盘${reef}`,
    `雾兆 ${world.雾兆 ?? '?'}/100, 当前为${world.阶段 ?? '?'}`,
    '</潮汐告示牌>',
  ].join('\n');
}

// ---------------------------------------------------------------- 过滤器

/** 全卡唯一的条目过滤器: 按条目名分派, 再按 purpose 决定给谁 */
export function decideDynamicEntry(
  entry_name: string,
  ctx: FilterContext,
  env: FilterEnv,
): boolean | string | undefined {
  const { stat, purpose = 'main' } = ctx;
  if (!ready(stat)) {
    return undefined;
  }
  const name = entry_name.trim();

  if (name === CARRIER.现状) {
    return purpose === 'main' ? carrier(describeSituation(stat)) : false;
  }
  if (name === CARRIER.人物) {
    // 规划模型在意图说明里能看到全部变量, 不用再给
    if (purpose === 'plan') {
      return false;
    }
    const scene = sceneOf(ctx);
    return carrier(purpose === 'main' ? describePeople(stat, scene) : describePeopleToUpdate(stat, scene));
  }
  if (name === CARRIER.提醒) {
    // 分步更新关着时 ERA 不认 [era_update], 条目照常走主生成: 那时由剧情模型写指令, 要发给它
    const writer = purpose === 'extra' || (purpose === 'main' && !env.extraUpdate);
    return writer ? carrier(describeUpdateHints(stat)) : false;
  }

  const area = name.match(/\[区域:([^\]]+)\]/);
  if (area) {
    return area[1] === stat.世界.区域;
  }
  const phase = name.match(/\[阶段:([^\]]+)\]/);
  if (phase) {
    return phase[1] === stat.世界.阶段;
  }
  if (name.includes('[潮汐告示]')) {
    return describeTideBoard(stat);
  }
  return undefined;
}
