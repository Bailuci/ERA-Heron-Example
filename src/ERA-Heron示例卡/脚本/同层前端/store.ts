/**
 * 同层前端的状态与全部操作.
 *
 * 变量读取: util/era.ts 的 defineEraDataStore, 只读且经过 schema 校验.
 * 变量写入: Era.commit (atomic + 幂等键 key)、Era.applyText、回合楼层正文里的指令. 界面从不直接改 data.
 */
import { defineEraDataStore, requireEra } from '@util/era';
import { Schema } from '../../schema';
import { AREAS, ITEM_EFFECTS, REEF_TIDE, SELL_PRICES, SHOP_ITEMS, tideAt, type Area } from '../../共享/规则';
import {
  cleanStory,
  cleanStreaming,
  extractCommandBlocks,
  extractOptionsBlock,
  parseOptions,
  planInjection,
  readPlanSummary,
  replaceNames,
} from './lib/story';
import {
  appendFloor,
  buildHistory,
  collectDynamicEntries,
  deleteFloors,
  readExtraSettings,
  waitForFloor,
  type ExtraSettings,
} from './lib/turn';

/** ERA 变量 (只读, 经过 schema 校验) */
export const useEraStore = defineEraDataStore(Schema, 'xinwan');

export type Floor = {
  id: number;
  role: 'user' | 'assistant' | 'system';
  raw: string;
  story: string;
  plan: string;
};
export type ToolCall = { name: string; args: any; ok: boolean; result?: any; error?: string };
export type Notice = { id: number; kind: 'ok' | 'info' | 'warn' | 'error'; text: string };
export type Stage = 'idle' | 'waiting' | 'planning' | 'generating' | 'writing' | 'updating';

/** 需要回到指定地点才能领赏的任务 */
export const QUEST_CLAIM_AT: Record<string, Area> = { 退潮拾遗: '守潮会' };

export const STAGE_TEXT: Record<Stage, string> = {
  idle: '',
  waiting: '等上一轮变量更新完成',
  planning: '正在结算这次行动 (正文前规划)',
  generating: '雾里传来回音 (生成中)',
  writing: '记下这一回合',
  updating: '更新模型正在记账 (分步更新)',
};

/** 能力与对应的最低版本; ERA最低版本为 2.0.4, 实际用到的能力在这里检查 */
const NEEDED_FEATURES: [string, string][] = [
  ['tools', '工具调用 <EraFCall>'],
  ['exprFns', '自定义公式函数'],
  ['plan', '正文前规划'],
  ['commitKey', '提交幂等键'],
  ['setMessageText', '修订回合正文'],
  ['entryFilter', '条目过滤器'],
  ['sync', '同步等待 Era.sync'],
  ['extraAuto', '分步设置与自动解析'],
];

export const useGameStore = defineStore('xinwan_game', () => {
  const era = useEraStore();

  const floors = ref<Floor[]>([]);
  const openingCount = ref(1);
  const openingIndex = ref(0);
  const stage = ref<Stage>('idle');
  const busy = computed(() => stage.value !== 'idle');
  const streaming = ref('');
  const draft = ref('');
  const notices = ref<Notice[]>([]);
  const toolsByMk = ref<Record<string, ToolCall[]>>({});
  const issuesByMk = ref<Record<string, string[]>>({});
  const selectedMks = ref<(string | null)[]>([]);
  const extraRunning = ref(false);
  const extraMessage = ref('');
  const settings = ref<ExtraSettings>({ extra: false, plan: false });
  const planCard = ref<{ status: string; summary: string; problems: string[] } | null>(null);
  const planFailed = ref<{ action: string; reason: string } | null>(null);
  const lastInjected = ref<string[]>([]);
  const missingFeatures = ref<string[]>([]);
  const versionOk = ref(true);
  /** 待确认的“重写 / 撤销”: 这一楼上挂着界面操作时要先确认 */
  const confirmDiscard = ref<{ kind: 'reroll' | 'undo'; count: number } | null>(null);
  let generationId = '';
  let noticeSeq = 0;
  let stoppedByUser = false;
  let chatId = SillyTavern.getCurrentChatId();

  function notify(kind: Notice['kind'], text: string) {
    const id = ++noticeSeq;
    notices.value = [...notices.value.slice(-3), { id, kind, text }];
    setTimeout(() => dismiss(id), kind === 'error' ? 12000 : 6000);
  }
  function dismiss(id: number) {
    notices.value = notices.value.filter(item => item.id !== id);
  }
  // 错误对象可能来自 ERA 的 iframe, 跨 iframe 时 instanceof Error 不成立
  const errorText = (error: unknown) => String((error as { message?: unknown })?.message ?? error);

  // ---------------------------------------------------------------- 楼层

  /** 清洗结果按楼层缓存, 长聊天里每次刷新不用重新清洗所有楼 */
  const storyCache = new Map<number, { raw: string; story: string; plan: string }>();
  function refresh() {
    const messages = getChatMessages(`0-{{lastMessageId}}`) ?? [];
    floors.value = messages.map(message => {
      let cached = storyCache.get(message.message_id);
      if (!cached || cached.raw !== message.message) {
        cached = {
          raw: message.message,
          story: replaceNames(cleanStory(message.message)),
          plan: readPlanSummary(message.message),
        };
        storyCache.set(message.message_id, cached);
      }
      return { id: message.message_id, role: message.role, ...cached };
    });
    const greeting = getChatMessages(0, { include_swipes: true })?.[0];
    openingCount.value = greeting?.swipes?.length ?? 1;
    openingIndex.value = greeting?.swipe_id ?? 0;
    settings.value = readExtraSettings();
  }
  /** 酒馆事件常常成串到来, 合并成一次刷新 */
  const refreshSoon = _.debounce(refresh, 80);

  /** 换了聊天: 清掉上一个聊天留下的界面状态 */
  function resetForChat() {
    if (generationId) {
      stopGenerationById(generationId);
      generationId = '';
    }
    try {
      Era.extra.abort();
    } catch {
      // 没有正在进行的更新
    }
    storyCache.clear();
    streaming.value = '';
    draft.value = '';
    planCard.value = null;
    planFailed.value = null;
    confirmDiscard.value = null;
    claimedKeys.value = {};
    toolsByMk.value = {};
    issuesByMk.value = {};
    lastInjected.value = [];
    quotes.value = {};
    extraRunning.value = false;
    extraMessage.value = '';
    notices.value = [];
    selectedMks.value = ((getVariables({ type: 'chat' }) as any)?.ERAMetaData?.SelectedMks ?? []) as (string | null)[];
  }

  /** 回合进行中切换了聊天时抛出; 之后绝不能再往任何聊天里写 */
  class ChatSwitched extends Error {}
  function assertSameChat(expected: string) {
    if (SillyTavern.getCurrentChatId() !== expected) {
      throw new ChatSwitched('聊天已切换, 本回合作废');
    }
  }

  const lastFloor = computed(() => floors.value.at(-1) ?? null);
  const latestStoryFloor = computed(() => floors.value.findLast(floor => floor.role === 'assistant') ?? null);
  const options = computed(() => (latestStoryFloor.value ? parseOptions(latestStoryFloor.value.raw) : []));
  const latestMk = computed(() => (latestStoryFloor.value ? (selectedMks.value[latestStoryFloor.value.id] ?? '') : ''));
  const latestTools = computed(() => toolsByMk.value[latestMk.value] ?? []);
  const latestIssues = computed(() => issuesByMk.value[latestMk.value] ?? []);
  /** 最后一楼是没有得到回复的玩家行动 (停止生成、请求失败或中途刷新了页面) */
  const unanswered = computed(() => lastFloor.value?.role === 'user' && stage.value === 'idle');

  // ---------------------------------------------------------------- 回合

  async function callModel(action: string, historyEnd: number, summary: string): Promise<string> {
    const dynamic = await collectDynamicEntries(Era.getCurrentVars().statWithoutMeta);
    lastInjected.value = dynamic.names;
    // ERA 2.0.8 起在 generate() 里自己运行条目过滤器, 动态条目由世界书照常发出; 更早的版本要自己注入
    const eraFilters = Era.features?.includes('generateFilters') ?? false;
    const history = buildHistory(historyEnd);
    const prompts: InjectionPrompt[] = [
      // 酒馆助手在自带历史时按从旧到新的顺序扫描世界书关键词, 最近的剧情可能扫不到;
      // 这条只参与扫描、不发给模型, 让“人物”这类关键词条目按最近两楼触发
      {
        id: 'xinwan-scan',
        position: 'none',
        depth: 0,
        role: 'system',
        should_scan: true,
        content: history
          .slice(-2)
          .map(item => item.content)
          .join('\n'),
      },
    ];
    if (dynamic.content && !eraFilters) {
      prompts.push({ id: 'xinwan-dynamic', position: 'in_chat', depth: 4, role: 'system', content: dynamic.content });
    }
    if (summary) {
      const injection =
        typeof Era.extra?.planInjection === 'function'
          ? Era.extra.planInjection(historyEnd) || planInjection(summary)
          : planInjection(summary);
      prompts.push({ id: 'xinwan-plan', position: 'in_chat', depth: 0, role: 'system', content: injection });
    }
    generationId = `xinwan-${Date.now()}`;
    const listener = eventOn(iframe_events.STREAM_TOKEN_RECEIVED_FULLY, (text: string, id: string) => {
      if (id === generationId) {
        streaming.value = cleanStreaming(text);
      }
    });
    // 自己注入、自己撤销: 交给 generate() 的 injects 在请求报错时不会被移除, 旧的“本轮结算”会漏进下一次生成
    const injected = injectPrompts(prompts);
    try {
      // 没有开启 should_return_reasoning 或 tools, 返回值是回复文本
      return await generate({
        generation_id: generationId,
        user_input: action,
        should_silence: true,
        should_stream: true,
        overrides: { chat_history: { prompts: history } },
      });
    } finally {
      injected.uninject();
      listener.stop();
      streaming.value = '';
    }
  }

  /** 剧情楼写入之后: 开启分步更新时由更新模型补指令 (createChatMessages 不会触发自动解析) */
  async function maybeRunExtra(message_id: number, reply: string, chat: string) {
    if (!settings.value.extra) {
      return;
    }
    // 剧情回复里已经带指令时不再解析, 否则同一件事会记两次 (与 ERA 自动触发的判断一致)
    if (Era.parseCommands(reply).commands.length > 0) {
      return;
    }
    stage.value = 'updating';
    const mk = await waitForFloor(message_id);
    assertSameChat(chat);
    const result =
      typeof Era.extra?.autoRun === 'function' ? await Era.extra.autoRun(message_id) : await Era.extra.run(mk);
    if (result && !result.ok && result.status !== 'aborted') {
      notify('warn', `分步更新没有成功: ${result.problems[0] ?? result.status}. 可以在 ERA 面板重新解析.`);
    }
  }

  async function answer(action: string, userFloorId: number, summary: string, chat: string) {
    stage.value = 'generating';
    stoppedByUser = false;
    const reply = await callModel(action, userFloorId, summary);
    assertSameChat(chat);
    if (!reply.trim()) {
      throw new Error('模型返回了空内容');
    }
    stage.value = 'writing';
    const replyId = await appendFloor('assistant', reply, true);
    assertSameChat(chat);
    refresh();
    await maybeRunExtra(replyId, reply, chat);
  }

  function reportTurnError(error: unknown) {
    if (error instanceof ChatSwitched) {
      return;
    }
    if (stoppedByUser) {
      notify('info', '已停止生成.');
    } else {
      notify('error', `这一回合没有完成: ${errorText(error)}`);
    }
  }

  /**
   * 一个完整回合: 等待分步更新 → (可选) 正文前规划 → 写玩家楼 → generate() → 写剧情楼 → (可选) 分步更新.
   * skipPlan 用于规划失败后“跳过结算直接发送”.
   */
  async function sendAction(text: string, skipPlan = false) {
    const action = text.trim();
    if (!action || busy.value) {
      return;
    }
    if (lastFloor.value?.role === 'user') {
      notify('warn', '上一个行动还没有回复, 先点“补写回复”或“撤销本回合”.');
      return;
    }
    planFailed.value = null;
    planCard.value = null;
    confirmDiscard.value = null;
    stage.value = 'waiting';
    const chat = SillyTavern.getCurrentChatId();
    let userFloorId = -1;
    let summary = '';
    try {
      await Era.extra.wait();
      assertSameChat(chat);
      settings.value = readExtraSettings();
      let userMessage = action;
      if (settings.value.plan && !skipPlan) {
        stage.value = 'planning';
        const plan = await Era.extra.plan(action);
        assertSameChat(chat);
        planCard.value = { status: plan.status, summary: plan.summary, problems: plan.problems };
        if (plan.status === 'failed') {
          planFailed.value = { action, reason: plan.problems[0] ?? '未知原因' };
          return;
        }
        if (plan.status === 'aborted') {
          return;
        }
        if (plan.status === 'done') {
          // plan.text 带 <era_plan>: 写进玩家楼后, 结算结果立即生效, 重写时沿用
          userMessage = plan.text;
          summary = plan.summary;
        }
      }
      draft.value = '';
      stage.value = 'writing';
      userFloorId = await appendFloor('user', userMessage, summary !== '');
      assertSameChat(chat);
      refresh();
      await answer(action, userFloorId, summary, chat);
    } catch (error) {
      reportTurnError(error);
      // 没有结算结果的玩家楼撤掉, 把输入还给玩家. 带结算结果的保留: 否则“停止”就等于免费重掷骰子
      if (!(error instanceof ChatSwitched) && userFloorId >= 0 && !summary && getLastMessageId() === userFloorId) {
        await deleteFloors([userFloorId]);
        draft.value = action;
      }
    } finally {
      stage.value = 'idle';
      refresh();
    }
  }

  function stop() {
    if (generationId) {
      stoppedByUser = true;
      stopGenerationById(generationId);
    }
  }

  /** 给没有回复的玩家楼写回复 (调用方负责检查和复位忙碌状态) */
  async function replyToLastUserFloor() {
    const chat = SillyTavern.getCurrentChatId();
    try {
      await Era.extra.wait();
      assertSameChat(chat);
      refresh();
      const floor = floors.value.at(-1);
      if (!floor || floor.role !== 'user') {
        return;
      }
      await answer(cleanStory(floor.raw), floor.id, floor.plan, chat);
    } catch (error) {
      reportTurnError(error);
    } finally {
      stage.value = 'idle';
      refresh();
    }
  }

  async function completeLastTurn() {
    if (lastFloor.value?.role !== 'user' || busy.value) {
      return;
    }
    stage.value = 'waiting';
    await replyToLastUserFloor();
  }

  /** 挂在某一楼上的界面操作数量 (购买、移动、领赏、休整等旁路写入) */
  function panelWritesOn(message_id: number): number {
    const mk = selectedMks.value[message_id] ?? '';
    return ((getVariables({ type: 'chat' }) as any)?.ERAMetaData?.ApiOps?.[mk]?.ops ?? []).length;
  }

  /** 重写本回合: 删掉剧情楼, 沿用玩家楼 (包括已经结算的规划) 重新生成 */
  async function reroll(confirmed = false) {
    const reply = lastFloor.value;
    if (!reply || reply.role !== 'assistant' || floors.value.at(-2)?.role !== 'user' || busy.value) {
      return;
    }
    const writes = panelWritesOn(reply.id);
    if (writes > 0 && !confirmed) {
      confirmDiscard.value = { kind: 'reroll', count: writes };
      return;
    }
    confirmDiscard.value = null;
    stage.value = 'writing';
    try {
      await deleteFloors([reply.id]);
    } catch (error) {
      notify('error', `删除回复失败: ${errorText(error)}`);
      stage.value = 'idle';
      return;
    }
    await replyToLastUserFloor();
  }

  /** 撤销本回合: 删掉最后的剧情楼和玩家楼, 变量随之回滚 */
  async function undoTurn(confirmed = false) {
    if (busy.value || floors.value.length <= 1) {
      return;
    }
    const last = floors.value.at(-1)!;
    const writes = last.role === 'assistant' ? panelWritesOn(last.id) : 0;
    if (writes > 0 && !confirmed) {
      confirmDiscard.value = { kind: 'undo', count: writes };
      return;
    }
    confirmDiscard.value = null;
    const ids = [last.id];
    let action = '';
    if (last.role === 'user') {
      action = cleanStory(last.raw);
    } else if (floors.value.at(-2)?.role === 'user' && floors.value.length > 2) {
      ids.unshift(floors.value.at(-2)!.id);
      action = cleanStory(floors.value.at(-2)!.raw);
    }
    stage.value = 'writing';
    try {
      await deleteFloors(ids);
      draft.value = action;
      notify('ok', '已撤销本回合, 变量回到上一回合结束时.');
    } finally {
      stage.value = 'idle';
      refresh();
    }
  }

  /** 修订某个剧情楼的文字: 指令块原样保留, ERA 按新正文重算该楼 */
  function previewRevision(message_id: number, story: string): { body: string; stored: string } {
    const floor = floors.value.find(item => item.id === message_id);
    const commands = extractCommandBlocks(floor?.raw ?? '');
    const optionBlock = extractOptionsBlock(floor?.raw ?? '');
    // 状态栏占位符要带回去: ERA 只给最新一楼补占位符, 改写旧楼时丢了它, 原生聊天里那一楼就没有状态栏了
    const placeholder = floor?.raw.includes('<StatusPlaceHolderImpl/>') ? '<StatusPlaceHolderImpl/>' : '';
    const body = [story.trim(), optionBlock, ...commands, placeholder].filter(Boolean).join('\n\n');
    // keepMessageKey 返回实际会存下的文本: 带上这一楼的 <era_data> 与 <era_extra>
    return { body, stored: Era.keepMessageKey(body, message_id) };
  }
  async function reviseFloor(message_id: number, story: string): Promise<boolean> {
    if (busy.value) {
      return false;
    }
    stage.value = 'writing';
    forgetDiagnostics(selectedMks.value[message_id] ?? '');
    try {
      await Era.setMessageText(message_id, previewRevision(message_id, story).body);
      notify('ok', `第 ${message_id} 楼已改写, 变量按新正文重算.`);
      return true;
    } catch (error) {
      notify('error', `改写失败: ${errorText(error)}`);
      return false;
    } finally {
      stage.value = 'idle';
      refresh();
    }
  }

  /** 换开场: 只有开场一楼时可用 */
  async function switchOpening(index: number) {
    if (busy.value || floors.value.length !== 1 || index === openingIndex.value) {
      return;
    }
    stage.value = 'writing';
    try {
      await setChatMessages([{ message_id: 0, swipe_id: index }]);
      // setChatMessages 不会通知 ERA, 主动请求同步 (2.0.4 可用 Era.sync 等待完成)
      if (typeof Era.sync === 'function') {
        await Era.sync('auto');
      } else {
        await eventEmit('era:forceSync', { mode: 'auto' });
        await new Promise(resolve => setTimeout(resolve, 600));
      }
      await waitForFloor(0);
    } finally {
      stage.value = 'idle';
      refresh();
    }
  }

  // ---------------------------------------------------------------- 界面写入

  /** 界面写入的公共外壳: 生成中不写; 被拒绝或被幂等键跳过时告诉玩家原因 */
  async function reportWrite(
    label: string,
    write: () => Promise<Era.WriteResult>,
    options: { quiet?: boolean } = {},
  ): Promise<boolean> {
    if (busy.value) {
      notify('warn', '生成中, 稍等一下.');
      return false;
    }
    confirmDiscard.value = null;
    try {
      const result = await write();
      if (result.skipped) {
        notify('info', `${label}: 同一个幂等键在这一楼已经写过, 这次跳过 (skipped).`);
      } else if (!options.quiet) {
        notify('ok', label);
      }
      return !result.skipped;
    } catch (error) {
      notify('error', `${label}没有生效: ${errorText(error)}`);
      return false;
    }
  }

  /** 按钮写入走原子提交: 任何一项不能生效就整体放弃. 带 key 的写入在同一楼只生效一次 */
  function commitAtomic(
    label: string,
    operations: Era.CommitOperation | Era.CommitOperation[],
    options: { key?: string; quiet?: boolean } = {},
  ): Promise<boolean> {
    return reportWrite(
      label,
      () => era.commit(operations, { atomic: true, ...(options.key ? { key: options.key } : {}) }),
      options,
    );
  }

  const stat = computed(() => era.data);

  /** 讨价: 用变量里的 公式.讨价 试算 (simulate 不写入), 与 AI 用 call() 算出的价钱一致 */
  const quotes = ref<Record<string, number>>({});
  let quoteInputs = '';
  async function refreshQuotes() {
    const current = Era.getCurrentVars().statWithoutMeta;
    const favor = Number(_.get(current, '人物.苏阿满.好感', 0));
    const inputs = `${favor}|${String(_.get(current, '公式.讨价', ''))}`;
    if (inputs === quoteInputs && !_.isEmpty(quotes.value)) {
      return;
    }
    quoteInputs = inputs;
    const next: Record<string, number> = {};
    for (const goods of SHOP_ITEMS) {
      // 公式出错时 simulate 不抛错, 只在 problems 里说明, 变量保持原值; 这时必须退回标价,
      // 否则会把“玩家现有铜钱”当成价钱
      let price: number = goods.price;
      try {
        const simulated = await Era.simulate(
          `<VariableEdit>{"主角":{"铜钱":{"$expr":"call(公式.讨价, ${goods.price}, ${favor})"}}}</VariableEdit>`,
        );
        if (simulated.problems.length === 0) {
          price = Number(_.get(simulated.stat, '主角.铜钱', goods.price));
        } else {
          console.warn('[蜃湾界面] 讨价公式没有生效', simulated.problems);
        }
      } catch (error) {
        console.warn('[蜃湾界面] 讨价试算失败', error);
      }
      next[goods.name] = price;
    }
    quotes.value = next;
  }

  async function buy(name: string) {
    const goods = SHOP_ITEMS.find(item => item.name === name);
    const hero = stat.value?.主角;
    if (!goods || !hero) {
      return;
    }
    const price = quotes.value[name] ?? goods.price;
    const owned = stat.value?.背包?.[name];
    await commitAtomic(`买下${name} (${price} 文)`, [
      { edit: { 主角: { 铜钱: `-=${price}` } } },
      owned
        ? { edit: { 背包: { [name]: { 数量: '+=1' } } } }
        : { insert: { 背包: { [name]: { 数量: 1, 类别: goods.category, 备注: goods.note } } } },
    ]);
  }

  /** 消耗一件: 还有余量时减一, 用光时删掉 */
  const consumeOps = (name: string, count: number): Era.CommitOperation =>
    count > 1 ? { edit: { 背包: { [name]: { 数量: '-=1' } } } } : { delete: { 背包: { [name]: {} } } };

  async function useItem(name: string) {
    const item = stat.value?.背包?.[name];
    const effect = ITEM_EFFECTS[name];
    const hero = stat.value?.主角;
    if (!item || item.数量 < 1 || !effect || !hero) {
      return;
    }
    const heroEdit: Record<string, any> = {};
    if (effect.生命) heroEdit.生命 = `+=${effect.生命}`;
    if (effect.心力) heroEdit.心力 = `+=${effect.心力}`;
    if (effect.油量) heroEdit.提灯 = { 油量: `+=${effect.油量}` };
    const operations: Era.CommitOperation[] = [consumeOps(name, item.数量)];
    if (!_.isEmpty(heroEdit)) {
      operations.push({ edit: { 主角: heroEdit } });
    }
    if (effect.removes) {
      const rest = hero.状态.filter(tag => !effect.removes!.includes(tag));
      if (rest.length !== hero.状态.length) {
        operations.push({ patch: [{ op: 'replace', path: '/主角/状态', value: rest }] });
      }
    }
    await commitAtomic(`${effect.label}: ${name}`, operations);
  }

  /** 丢弃整件物品; 信物受 $meta.necessary 保护, 提交会被拒绝并说明原因 */
  async function dropItem(name: string) {
    await commitAtomic(`丢掉${name}`, { delete: { 背包: { [name]: {} } } });
  }

  async function sellItem(name: string) {
    const item = stat.value?.背包?.[name];
    const price = SELL_PRICES[name];
    if (!item || item.数量 < 1 || !price) {
      return;
    }
    await commitAtomic(`把${name}交给守潮会 (+${price} 文)`, [consumeOps(name, item.数量), { edit: { 主角: { 铜钱: `+=${price}` } } }]);
  }

  async function travel(area: Area) {
    const world = stat.value?.世界;
    if (!world || world.区域 === area) {
      return;
    }
    const time = stat.value!.时间;
    // 路上要走一个时辰, 看的是到达时的潮位
    const arrival = tideAt(time.天 * 24 + time.时 + 1, Math);
    if (area === '沉钟礁' && !(arrival <= REEF_TIDE)) {
      notify('warn', `一个时辰后潮位是 ${arrival}, 到了礁盘也淹在水下. 等退潮再去.`);
      return;
    }
    await commitAtomic(`动身去${area} (过了一个时辰)`, { edit: { 世界: { 区域: area }, 时间: { 时: '+=1' } } });
  }

  async function toggleLamp() {
    const lamp = stat.value?.主角.提灯;
    if (!lamp) {
      return;
    }
    if (!lamp.点亮 && lamp.油量 <= 0) {
      notify('warn', '灯里没油了.');
      return;
    }
    // store.patch 是 <VariablePatch> 的界面版 (数组增删、整体替换、改名、开关取反), 等价于 commit({ patch })
    await reportWrite(lamp.点亮 ? '吹熄提灯' : '点亮提灯', () =>
      era.patch({ op: 'toggle', path: '/主角/提灯/点亮' }, { atomic: true }),
    );
  }

  async function feedBeacon() {
    const item = stat.value?.背包?.鱼油;
    if (!item || item.数量 < 1 || stat.value?.世界.区域 !== '灯塔岬') {
      return;
    }
    const operations: Era.CommitOperation[] = [
      consumeOps('鱼油', item.数量),
      { edit: { 世界: { 雾兆: '-=6' }, 人物: { 崔望潮: { 好感: '+=3' } } } },
    ];
    if (stat.value?.任务?.灯油告急?.状态 === '进行中') {
      operations.push({ edit: { 任务: { 灯油告急: { 进度: '+=1' } } } });
    }
    await commitAtomic('给灯塔大灯添了一份油', operations);
  }

  async function startQuest(name: string) {
    await commitAtomic(`接下任务: ${name}`, { edit: { 任务: { [name]: { 状态: '进行中' } } } });
  }

  /**
   * 领赏. 两层防重复: 状态必须是“可领取” (挡住跨楼层的重复领取);
   * 幂等键 key 只在目标楼内去重 (挡住同一楼的连点、重复事件).
   */
  async function claimReward(name: string) {
    const quest = stat.value?.任务?.[name];
    if (!quest || quest.状态 !== '可领取') {
      return;
    }
    if (QUEST_CLAIM_AT[name] && stat.value?.世界.区域 !== QUEST_CLAIM_AT[name]) {
      notify('warn', `「${name}」要回${QUEST_CLAIM_AT[name]}领赏.`);
      return;
    }
    const mk = selectedMks.value[latestStoryFloor.value?.id ?? -1] ?? '';
    await commitAtomic(
      `领到「${name}」的酬劳 ${quest.酬劳} 文`,
      { edit: { 任务: { [name]: { 状态: '已完成' } }, 主角: { 铜钱: `+=${quest.酬劳}`, 历练: '+=20' } } },
      { key: `领赏:${name}` },
    );
    claimedKeys.value = { ...claimedKeys.value, [name]: mk };
  }
  /** 记下刚在哪一楼 (按消息密钥) 领过赏, 只在同一楼里提供“重复提交”演示: 幂等键只在目标楼内去重 */
  const claimedKeys = ref<Record<string, string>>({});
  const canReplayClaim = (name: string) => !!claimedKeys.value[name] && claimedKeys.value[name] === latestMk.value;
  async function replayClaim(name: string) {
    const quest = stat.value?.任务?.[name];
    if (!quest || !canReplayClaim(name)) {
      return;
    }
    await commitAtomic(
      `重复领取「${name}」`,
      { edit: { 主角: { 铜钱: `+=${quest.酬劳}` } } },
      { key: `领赏:${name}` },
    );
  }

  const canRest = computed(() => {
    const world = stat.value?.世界;
    const time = stat.value?.时间;
    return !!world && !!time && (world.区域 === '灯塔岬' || world.区域 === '守潮会') && time.休整日 !== time.天;
  });

  /** 休整一夜: 不请求模型, 用 Era.applyText 执行一段指令, 其中的回复量由 $expr 掷骰 */
  async function rest() {
    const hero = stat.value?.主角;
    const time = stat.value?.时间;
    if (!hero || !time || !canRest.value || busy.value) {
      return;
    }
    const awake = hero.状态.filter(tag => tag !== '困倦' && tag !== '寒颤');
    const blocks = [
      '<VariableEdit>',
      JSON.stringify({
        // 记“睡醒那天”: 跨过零点的休整不能让人当天再睡一次
        时间: { 时: '+=8', 休整日: time.天 + Math.floor((time.时 + 8) / 24) },
        主角: {
          生命: { $expr: 'min(主角.生命上限, 主角.生命 + 15 + roll(1, 10))' },
          心力: { $expr: 'min(主角.心力上限, 主角.心力 + 加值(主角.潮感) + roll(6, 12))' },
        },
      }),
      '</VariableEdit>',
      `<VariablePatch>${JSON.stringify([{ op: 'replace', path: '/主角/状态', value: awake }])}</VariablePatch>`,
    ];
    if (stat.value?.世界.区域 === '灯塔岬') {
      // 在大灯底下过夜, 雾退一些: 给异变期留一条回到平静期的路
      blocks.push(`<VariableEdit>${JSON.stringify({ 世界: { 雾兆: '-=10' } })}</VariableEdit>`);
    }
    if (stat.value?.任务?.落脚处?.状态 === '进行中') {
      blocks.push(`<VariableEdit>${JSON.stringify({ 任务: { 落脚处: { 进度: '+=1' } } })}</VariableEdit>`);
    }
    try {
      const result = await Era.applyText(blocks.join('\n'), { atomic: true, key: `休整:第${time.天}天` });
      notify(result.skipped ? 'info' : 'ok', result.skipped ? '今天已经休整过了 (skipped).' : '歇了一夜, 精神好些了.');
    } catch (error) {
      notify('error', `休整没有生效: ${errorText(error)}`);
    }
  }

  // ---------------------------------------------------------------- 历史与自检

  async function snapshotAt(message_id: number): Promise<any> {
    return (await Era.getVarsAt(message_id)).statWithoutMeta;
  }

  async function previewDynamicEntries() {
    return await collectDynamicEntries(Era.getCurrentVars().statWithoutMeta);
  }

  async function selfCheck() {
    const registrations = {
      变量结构: Era.hasSchema(),
      限额钩子: Era.hasHook('蜃湾.单回合限额', 'before'),
      时间潮汐钩子: Era.hasHook('蜃湾.时间与潮汐', 'after'),
      工具检定: Era.hasTool('检定'),
      工具赶海: Era.hasTool('赶海'),
      公式函数加值: Era.hasExprFn('加值'),
      条目过滤器: Era.hasEntryFilter('蜃湾.区域与阶段'),
    };
    const schema = await Era.checkSchema();
    // 试算一段故意越界的指令: 不写入, 看结构与保护会拦下什么
    const trial = await Era.simulate(
      '<VariableEdit>{"主角":{"铜钱":"-=999999"},"公式":{"讨价":"0"}}</VariableEdit><VariableDelete>{"背包":{}}</VariableDelete>',
    );
    const liveDynamic = await previewDynamicEntries();
    return {
      version: Era.version,
      versionOk: versionOk.value,
      missing: missingFeatures.value,
      registrations,
      schema,
      trialProblems: trial.problems.map(problem =>
        problem.reason.startsWith(`${problem.path}:`) ? problem.reason : `${problem.path || '(根)'}: ${problem.reason}`,
      ),
      injected: lastInjected.value,
      liveDynamic,
      extraSettings: readExtraSettings(),
    };
  }

  // ---------------------------------------------------------------- 事件

  /** 本轮同步里收到过结算或报错的楼; ERA 在 writeDone 之前广播它们, 而且只在列表非空时广播 */
  const freshDiagnostics = new Set<string>();
  function forgetDiagnostics(mk: string) {
    if (!mk) {
      return;
    }
    toolsByMk.value = _.omit(toolsByMk.value, mk);
    issuesByMk.value = _.omit(issuesByMk.value, mk);
  }

  function bindEvents() {
    eventOn('era:writeDone', payload => {
      selectedMks.value = payload.selectedMks ?? [];
      // 这一楼重算后没有再报结算或错误, 说明旧的已经不成立
      if (payload.mk && !freshDiagnostics.has(payload.mk) && !payload.actions?.apiWrite) {
        forgetDiagnostics(payload.mk);
      }
      freshDiagnostics.clear();
      refreshSoon();
      refreshQuotes();
    });
    eventOn('era:toolResult', payload => {
      const next = { ...toolsByMk.value };
      for (const item of payload.results ?? []) {
        next[item.mk] = item.calls as ToolCall[];
        freshDiagnostics.add(item.mk);
      }
      toolsByMk.value = next;
    });
    eventOn('era:commandError', payload => {
      const grouped = _.groupBy(payload.errors ?? [], 'mk');
      const next = { ...issuesByMk.value };
      for (const [mk, errors] of Object.entries<any>(grouped)) {
        next[mk] = _.uniq(errors.map((error: any) => `${error.path || '(根)'}: ${error.reason}`));
        freshDiagnostics.add(mk);
      }
      issuesByMk.value = next;
    });
    eventOn('era:extraStatus', payload => {
      const running = payload.status === 'started' || payload.status === 'retry';
      extraRunning.value = running;
      extraMessage.value = running
        ? payload.status === 'retry'
          ? `分步更新重试中: ${payload.problems?.[0] ?? ''}`
          : '变量更新中…'
        : '';
    });
    for (const event of [
      tavern_events.MESSAGE_DELETED,
      tavern_events.MESSAGE_SWIPED,
      tavern_events.MESSAGE_EDITED,
      tavern_events.MESSAGE_UPDATED,
      tavern_events.MESSAGE_RECEIVED,
      tavern_events.MESSAGE_SENT,
    ]) {
      eventOn(event, () => refreshSoon());
    }
    eventOn(tavern_events.CHAT_CHANGED, () => {
      const next = SillyTavern.getCurrentChatId();
      if (next !== chatId) {
        chatId = next;
        resetForChat();
      }
      refreshSoon();
    });
  }

  async function init() {
    bindEvents();
    versionOk.value = await requireEra('2.0.4');
    await waitGlobalInitialized('Era');
    missingFeatures.value = NEEDED_FEATURES.filter(([feature]) => !Era.features?.includes(feature)).map(([, label]) => label);
    extraRunning.value = Era.extra.status().running.length > 0;
    extraMessage.value = extraRunning.value ? '变量更新中…' : '';
    selectedMks.value = ((getVariables({ type: 'chat' }) as any)?.ERAMetaData?.SelectedMks ?? []) as (string | null)[];
    refresh();
    await refreshQuotes();
  }

  return {
    floors,
    openingCount,
    openingIndex,
    stage,
    busy,
    streaming,
    draft,
    notices,
    extraRunning,
    extraMessage,
    settings,
    planCard,
    planFailed,
    lastInjected,
    confirmDiscard,
    canReplayClaim,
    missingFeatures,
    versionOk,
    lastFloor,
    latestStoryFloor,
    options,
    latestTools,
    latestIssues,
    unanswered,
    quotes,
    claimedKeys,
    canRest,
    areas: AREAS,
    notify,
    dismiss,
    refresh,
    init,
    sendAction,
    stop,
    completeLastTurn,
    reroll,
    undoTurn,
    previewRevision,
    reviseFloor,
    switchOpening,
    buy,
    useItem,
    dropItem,
    sellItem,
    travel,
    toggleLamp,
    feedBeacon,
    startQuest,
    claimReward,
    replayClaim,
    rest,
    snapshotAt,
    previewDynamicEntries,
    selfCheck,
  };
});
