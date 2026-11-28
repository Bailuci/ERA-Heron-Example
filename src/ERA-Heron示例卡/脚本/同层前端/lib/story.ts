/**
 * 楼层正文的清洗与解析.
 *
 * 楼层里除了剧情还有 ERA 的元数据、指令块、规划块, 以及预设可能带来的思考内容.
 * 界面显示和 generate() 的历史记录都要先清掉它们:
 * 用 overrides.chat_history 自带历史时, 角色卡正则不会生效, 清洗必须自己做.
 */

const ERA_BLOCKS = [
  /<era_data>[\s\S]*?<\/era_data>/gi,
  /<era_extra>[\s\S]*?<\/era_extra>/gi,
  /<era_plan>[\s\S]*?<\/era_plan>/gi,
  /<Variable(Think|Insert|Edit|Delete|Patch)>[\s\S]*?<\/Variable\1>/gi,
  // 正文里没闭合的 <EraFCall> 不能一直吞到后面某次调用的结束标签 (与 ERA 的匹配规则一致)
  /<EraFCall\b(?:"[^"]*"|'[^']*'|[^>"'])*?(?:\/>|>(?:(?!<EraFCall\b)[\s\S])*?<\/EraFCall\s*>)/gi,
  /<StatusPlaceHolderImpl\/>/gi,
  /<!--[\s\S]*?-->/g,
];
// 中间不允许再出现开始标签: 正文里顺嘴提到一次 <行动选项>, 不能和后面真正的块连成一段
const OPTIONS_BLOCK = /<行动选项>((?:(?!<行动选项>)[\s\S])*?)<\/行动选项>/gi;
/**
 * 预设自带的界面块, 例如 <choice_panel>、<ink_scroll_summary>: 原生界面靠预设的正则处理它们,
 * 同层界面和自带历史不走那些正则. 按“带下划线或连字符的英文标签”整块去掉.
 */
const PRESET_BLOCKS = /<([a-z][a-z0-9]*(?:[_-][a-z0-9]+)+)(?:\s[^>]*)?>[\s\S]*?<\/\1\s*>/gi;
/** 常见的行内排版标签只去掉标签本身, 保留文字 */
const INLINE_TAGS = /<\/?(?:b|i|u|s|em|strong|span|font|br|p|div)\b[^>]*>/gi;

/** 去掉思考内容. 有些预设只输出结束标签 </think>, 这时它之前的全部算作思考 (与 ERA 的规则一致) */
export function stripThinking(text: string): string {
  let result = text.replace(/<(think|thinking)\b[^>]*>[\s\S]*?<\/\1>/gi, '');
  const stray = [...result.matchAll(/<\/(?:think|thinking)>/gi)].at(-1);
  if (stray) {
    result = result.slice(stray.index + stray[0].length);
  }
  return result.replace(/<(think|thinking)\b[^>]*>[\s\S]*$/i, '');
}

/** 取出最后一个行动选项块里的条目 */
export function parseOptions(raw: string): string[] {
  const blocks = [...stripThinking(raw).matchAll(OPTIONS_BLOCK)];
  const last = blocks.at(-1)?.[1] ?? '';
  return last
    .split('\n')
    .map(line => line.replace(/^\s*(?:[-*•]|\d+[.、)])\s*/, '').trim())
    .filter(line => line && !/^建议[一二三]$/.test(line))
    .slice(0, 4);
}

/** 剧情正文: 去掉思考、ERA 块和行动选项 */
export function cleanStory(raw: string): string {
  let text = stripThinking(String(raw ?? ''));
  for (const pattern of ERA_BLOCKS) {
    text = text.replace(pattern, '');
  }
  return text
    .replace(OPTIONS_BLOCK, '')
    .replace(/<行动选项>[\s\S]*$/i, '')
    .replace(PRESET_BLOCKS, '')
    .replace(INLINE_TAGS, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** 流式输出时尚未闭合的块也要藏起来 */
export function cleanStreaming(partial: string): string {
  let text = cleanStory(partial);
  for (const opener of [/<Variable[\s\S]*$/i, /<EraFCall[\s\S]*$/i, /<era_[\s\S]*$/i, /<!--[\s\S]*$/]) {
    text = text.replace(opener, '');
  }
  return text.replace(/<[^>\n]{0,20}$/, '').trim();
}

/** 思考内容与 ERA 自己写的块之外的部分: 从这里摘取要原样保留的内容 */
function visibleBody(raw: string): string {
  return stripThinking(String(raw ?? ''))
    .replace(/<era_data>[\s\S]*?<\/era_data>/gi, '')
    .replace(/<era_extra>[\s\S]*?<\/era_extra>/gi, '');
}

const COMMAND_BLOCKS =
  /<(VariableThink|VariableInsert|VariableEdit|VariableDelete|VariablePatch)>[\s\S]*?<\/\1>|<EraFCall\b(?:"[^"]*"|'[^']*'|[^>"'])*?(?:\/>|>(?:(?!<EraFCall\b)[\s\S])*?<\/EraFCall\s*>)/gi;

/**
 * 最后一个完整的行动选项块 (含标签), 用于修订正文时原样保留.
 * 必须先去掉思考内容: 模型常在思考里提到 <行动选项>, 直接在原文上匹配会把思考的后半段、正文和指令一起截出来,
 * 写回去后同一次工具调用就会执行两遍. 块里夹带的指令由 extractCommandBlocks 单独保留, 这里去掉免得重复.
 */
export function extractOptionsBlock(raw: string): string {
  const block = [...visibleBody(raw).matchAll(OPTIONS_BLOCK)].at(-1)?.[0] ?? '';
  return block.replace(COMMAND_BLOCKS, '');
}

/** 正文里可执行的指令块 (思考内容里的不算), 用于修订正文时原样保留 */
export function extractCommandBlocks(raw: string): string[] {
  return [...visibleBody(raw).matchAll(COMMAND_BLOCKS)].map(match => match[0]);
}

/**
 * 楼层文字里只替换称呼宏. 不要对楼层正文跑 substitudeMacros 之类的完整宏引擎:
 * 模型回复 (或别人分享的聊天) 里一句 {{getglobalvar::…}} 就能把全局变量 (其中可能有接口密钥)
 * 显示出来并发给模型, {{setvar}}、{{random}} 之类还会在每次刷新时重新执行.
 */
export function replaceNames(text: string): string {
  const user = SillyTavern.name1 ?? '你';
  const char = SillyTavern.name2 ?? '';
  return text.replace(/\{\{user\}\}|<user>/gi, () => user).replace(/\{\{char\}\}/gi, () => char);
}

/** 玩家楼里规划的结算摘要 */
export function readPlanSummary(raw: string): string {
  const plan = String(raw ?? '').match(/<era_plan>([\s\S]*?)<\/era_plan>/i)?.[1] ?? '';
  return plan.match(/<PlanSummary>([\s\S]*?)<\/PlanSummary>/i)?.[1]?.trim() ?? '';
}

/** 与 ERA 在原生生成时注入的文字一致 (generate() 不会触发那次注入, 由前端补上) */
export function planInjection(summary: string): string {
  return `<本轮结算>\n${summary}\n以上结果已经计入变量。正文按这个结果来写，不要改写结果，也不要再输出对应的变量指令。\n</本轮结算>`;
}
