/**
 * 回合相关的酒馆操作: 读取 ERA 分步更新设置、组装 generate() 的历史与注入.
 * 建楼、删楼并等 ERA 算完用 util/era_front.ts.
 */
import { decideDynamicEntry, isDynamicEntry } from '../../../共享/条目';
import { cleanStory, replaceNames } from './story';

export type ExtraSettings = { extra: boolean; plan: boolean };

/** 当前生效的分步更新与规划开关 (已合并角色卡推荐与玩家本机设置) */
export function readExtraSettings(): ExtraSettings {
  const { update, plan } = Era.extra.settings();
  return { extra: update, plan };
}

/**
 * 自带的对话历史: 清掉指令与元数据, 只留玩家的话和剧情正文.
 * 只取未隐藏的楼层: 玩家或总结插件隐藏掉的楼层, 原生生成不会发送, 这里也不发.
 */
export function buildHistory(until_exclusive: number, limit = 30): { role: 'user' | 'assistant'; content: string }[] {
  if (until_exclusive <= 0) {
    return [];
  }
  const floors = getChatMessages(`0-${until_exclusive - 1}`, { hide_state: 'unhidden' }).filter(floor => floor.role !== 'system');
  // 太长时保留开场和最近的若干楼; 先挑楼层再清洗, 长聊天不必清洗全部
  const picked = floors.length > limit ? [floors[0], ...floors.slice(-(limit - 1))] : floors;
  return picked
    .map(floor => ({ role: floor.role as 'user' | 'assistant', content: replaceNames(cleanStory(floor.message)) }))
    .filter(item => item.content);
}

/**
 * 按条目过滤器的同一个判定函数挑出这一回合的动态条目, 在工坊页显示. 酒馆助手低于 4.10.0 时 ERA 不能在
 * generate() 里运行过滤器, 那时由前端把它们注入提示词. 世界书文件里的开关保持关闭, 只读不写.
 */
export async function collectDynamicEntries(stat: any, action = ''): Promise<{ names: string[]; content: string }> {
  const book = getCharWorldbookNames('current').primary;
  if (!book) {
    return { names: [], content: '' };
  }
  const entries = (await getWorldbook(book))
    .filter(entry => isDynamicEntry(entry.name))
    .sort((a, b) => a.position.order - b.position.order);
  // 与 ERA 在主生成里给过滤器的参数一致: 最近两楼的原文加本回合输入
  const last = getLastMessageId();
  const recent = last < 0 ? [] : getChatMessages(`${Math.max(0, last - 1)}-${last}`);
  const ctx = { stat, text: [...recent.map(floor => floor.message), action].join('\n'), purpose: 'main' as const };
  const env = { extraUpdate: readExtraSettings().extra };
  const picked: { name: string; content: string }[] = [];
  for (const entry of entries) {
    const decision = decideDynamicEntry(entry.name, ctx, env);
    if (decision === true) {
      picked.push({ name: entry.name, content: entry.content });
    } else if (typeof decision === 'string') {
      picked.push({ name: entry.name, content: decision });
    }
  }
  return { names: picked.map(item => item.name), content: picked.map(item => item.content).join('\n') };
}
