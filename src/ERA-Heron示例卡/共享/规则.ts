/**
 * 《蜃湾异闻》共用规则: 卡片扩展脚本与同层前端都从这里读, 保证两边行为一致.
 * 这里只放纯函数和常量, 不读写任何酒馆状态.
 */

export const AREAS = ['灯塔岬', '鱼市', '沉钟礁', '守潮会'] as const;
export type Area = (typeof AREAS)[number];

/** 沉钟礁的礁盘在潮位低于这个值时露出水面 */
export const REEF_TIDE = -0.2;
/** 留在礁上时, 潮位涨过这个值会被迫撤回鱼市 */
export const REEF_FLOOD_TIDE = 0.3;
/** 雾兆升到上阈值进入异变期, 回落到下阈值才回到平静期 (滞回, 避免来回跳) */
export const OMEN_ENTER = 60;
export const OMEN_LEAVE = 30;
/** 潮汐周期 (小时), 比 12 略长, 所以每天的低潮时刻会往后挪 */
export const TIDE_PERIOD = 12.4;

/** 模型常用的简称 → 变量里的人名. 前置钩子按它归一, 否则“阿满”会在人物里多出一个人 */
export const PERSON_ALIASES: Readonly<Record<string, string>> = {
  望潮: '崔望潮',
  崔伯: '崔望潮',
  阿满: '苏阿满',
  问渠: '季问渠',
};

/** 某一时刻 (天*24+时) 的潮位, 保留两位小数. 钩子与工具传 ctx.math (确定性), 界面提示传 Math */
export function tideAt(hour: number, math: { sin: (x: number) => number; PI: number; round: (x: number) => number }): number {
  return math.round(math.sin((hour / TIDE_PERIOD) * 2 * math.PI) * 100) / 100;
}

/** 属性加值: 公式函数 `加值(属性)`、检定、赶海与自由发挥的 $expr 共用 */
export function attributeModifier(value: number): number {
  return Math.floor((value - 10) / 2);
}

/** 鱼市货架: 标价经变量里的 `公式.讨价` 按苏阿满的好感打折 */
export const SHOP_ITEMS = [
  { name: '鱼油', price: 14, category: '消耗品', note: '给提灯添油, 或送去灯塔' },
  { name: '止血草膏', price: 20, category: '消耗品', note: '恢复生命' },
  { name: '姜汤', price: 10, category: '消耗品', note: '暖身定神' },
  { name: '干粮', price: 6, category: '消耗品', note: '垫肚子, 恢复少许生命' },
  { name: '干布', price: 8, category: '消耗品', note: '擦干身子, 去掉湿冷' },
] as const;

export type ItemEffect = {
  /** 界面上的动词 */
  label: string;
  生命?: number;
  心力?: number;
  油量?: number;
  /** 使用后移除的状态标签 */
  removes?: readonly string[];
};

export const ITEM_EFFECTS: Record<string, ItemEffect> = {
  鱼油: { label: '给提灯添油', 油量: 50 },
  止血草膏: { label: '敷药', 生命: 25 },
  姜汤: { label: '喝下', 心力: 15, removes: ['寒颤'] },
  干粮: { label: '吃掉', 生命: 8 },
  干布: { label: '擦干', removes: ['寒颤', '湿冷'] },
};

/** 守潮会收购价 (回潮物与能卖钱的杂物) */
export const SELL_PRICES: Record<string, number> = {
  刻名铜钮: 18,
  湿透的家书: 25,
  玻璃浮子: 8,
  旧船钉: 3,
};

/** 赶海掉落表, 权重越大越常见. 钟舌只能从剧情里得到, 不在表中 */
export const SHORE_LOOT = [
  { name: '旧船钉', category: '杂物', note: '锈得发红', weight: 5 },
  { name: '玻璃浮子', category: '回潮物', note: '绿玻璃里封着一团气泡', weight: 4 },
  { name: '刻名铜钮', category: '回潮物', note: '背面刻着一个姓名, 有的被人刮掉过', weight: 3 },
  { name: '湿透的家书', category: '回潮物', note: '墨迹洇开, 收信人的名字还认得出', weight: 2 },
] as const;

/** 由前端 generate() 注入、由条目过滤器在原生生成时选择的动态条目名字特征 */
export const DYNAMIC_ENTRY_PATTERN = /\[(?:区域:[^\]]+|阶段:[^\]]+|潮汐告示)\]/;

/**
 * 动态条目的唯一判定逻辑.
 * - 返回 true / false: 纳入 / 排除 (世界书文件里这些条目都是关闭的)
 * - 返回字符串: 纳入并替换内容
 * - 返回 undefined: 不表态
 */
export function decideDynamicEntry(name: string, stat: any): boolean | string | undefined {
  const area = stat?.世界?.区域;
  const phase = stat?.世界?.阶段;
  const area_match = name.match(/\[区域:([^\]]+)\]/);
  if (area_match) {
    return area_match[1] === area;
  }
  const phase_match = name.match(/\[阶段:([^\]]+)\]/);
  if (phase_match) {
    return phase_match[1] === phase;
  }
  if (name.includes('[潮汐告示]')) {
    return describeTideBoard(stat);
  }
  return undefined;
}

/** 潮汐告示牌: 过滤器返回的动态文本 */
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

/** 状态标签的展示说明 */
export const STATUS_HINTS: Record<string, string> = {
  重伤: '生命低于四分之一时自动出现',
  寒颤: '所有检定 -2, 喝姜汤或擦干可解',
  湿冷: '被潮水赶下礁盘时出现, 用干布擦掉',
  困倦: '休整一次后消失',
};
