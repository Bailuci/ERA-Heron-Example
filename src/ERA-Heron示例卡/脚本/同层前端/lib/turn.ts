/**
 * 回合相关的酒馆操作: 读取 ERA 分步更新设置、创建楼层并等待 ERA 算完、组装 generate() 的历史与注入.
 */
import { decideDynamicEntry, DYNAMIC_ENTRY_PATTERN } from '../../../共享/规则';
import { cleanStory, replaceNames } from './story';

export type ExtraSettings = { extra: boolean; plan: boolean };

/**
 * 当前生效的分步更新与规划开关. 规则与 ERA 一致:
 * 玩家本机设置 (全局变量 ERA额外模型) 的“变量更新方式”为“跟随角色卡”(默认) 时, 采用角色卡变量 ERA分步更新 里的推荐.
 */
export function readExtraSettings(): ExtraSettings {
  if (typeof Era !== 'undefined' && typeof Era.extra?.settings === 'function') {
    const s = Era.extra.settings();
    return { extra: s.update, plan: s.plan };
  }
  const player = (getVariables({ type: 'global' })['ERA额外模型'] ?? {}) as Record<string, any>;
  const card = (getVariables({ type: 'character' })['ERA分步更新'] ?? {}) as Record<string, any>;
  const follow = (player.变量更新方式 ?? '跟随角色卡') === '跟随角色卡';
  const effective = follow ? { ...player, ...card } : player;
  return {
    extra: (follow ? (card.变量更新方式 ?? '随AI输出') : player.变量更新方式) === '额外模型解析',
    plan: effective.正文前规划 === '开启',
  };
}

const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

function messageKeyOf(message_id: number): string | null {
  const meta = (getVariables({ type: 'chat' }) as any)?.ERAMetaData;
  return meta?.SelectedMks?.[message_id] ?? null;
}

/** 等 ERA 算完某一楼. 超时后请求一次同步再等, 仍不行就抛错 */
export async function waitForFloor(message_id: number, timeout = 8000): Promise<string> {
  let forced = false;
  const deadline = Date.now() + timeout * 2;
  while (Date.now() < deadline) {
    if (messageKeyOf(message_id)) {
      try {
        const snapshot = await Era.getVarsAt(message_id);
        return snapshot.mk;
      } catch {
        // 还没算完
      }
    }
    if (!forced && Date.now() > deadline - timeout) {
      forced = true;
      await eventEmit('era:forceSync', { mode: 'auto' });
    }
    await sleep(150);
  }
  throw new Error(`ERA 没有在限定时间内处理第 ${message_id} 楼`);
}

/** 追加一楼并返回消息 ID. wait 为 true 时等 ERA 执行完其中的指令 */
export async function appendFloor(role: 'user' | 'assistant', message: string, wait: boolean): Promise<number> {
  await createChatMessages([{ role, message }]);
  const message_id = getLastMessageId();
  if (wait) {
    await waitForFloor(message_id);
  }
  return message_id;
}

/** 酒馆助手的删除不会通知 ERA, 删完要主动请求同步 */
export async function deleteFloors(message_ids: number[]): Promise<void> {
  if (message_ids.length === 0) {
    return;
  }
  const done = new Promise<void>(resolve => {
    const listener = eventOn('era:writeDone', () => {
      listener.stop();
      resolve();
    });
    setTimeout(() => {
      listener.stop();
      resolve();
    }, 6000);
  });
  // 从后往前一楼一楼删: 酒馆助手一次删多楼时, 重绘消息会读到已经不存在的楼层, 控制台报 swipe_id 错误
  for (const message_id of [...message_ids].sort((a, b) => b - a)) {
    await deleteChatMessages([message_id]);
  }
  if (typeof Era !== 'undefined' && typeof Era.sync === 'function') {
    await Era.sync('auto');
    return;
  }
  await eventEmit('era:forceSync', { mode: 'auto' });
  await done;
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
 * 按条目过滤器的同一个判定函数挑出这一回合的动态条目. ERA 2.0.7 及更早在 generate() 里不运行过滤器,
 * 那时由前端把它们注入提示词; 2.0.8 起只用来在工坊页显示. 世界书文件里的开关保持关闭, 只读不写.
 */
export async function collectDynamicEntries(stat: any): Promise<{ names: string[]; content: string }> {
  const book = getCharWorldbookNames('current').primary;
  if (!book) {
    return { names: [], content: '' };
  }
  const entries = (await getWorldbook(book))
    .filter(entry => DYNAMIC_ENTRY_PATTERN.test(entry.name))
    .sort((a, b) => a.position.order - b.position.order);
  const picked: { name: string; content: string }[] = [];
  for (const entry of entries) {
    const decision = decideDynamicEntry(entry.name, stat);
    if (decision === true) {
      picked.push({ name: entry.name, content: entry.content });
    } else if (typeof decision === 'string') {
      picked.push({ name: entry.name, content: decision });
    }
  }
  return { names: picked.map(item => item.name), content: picked.map(item => item.content).join('\n') };
}
