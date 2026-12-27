/**
 * 《蜃湾异闻》卡片扩展脚本: ERA-Heron 的全部脚本能力都在这里注册.
 *
 * 全部用 util/era.ts 的 registerEra* 封装: 它会等 ERA 就绪, ERA 脚本被重载后在下一次
 * era:writeDone 自动补注册, 本脚本卸载时自动注销.
 *
 * 这里只做注册和读环境, 实现放在 共享/ 里写成纯函数, 才能在 Node 里直接测试:
 *   共享/钩子.ts  更新钩子      共享/条目.ts  条目过滤器与载体条目
 *
 * 重要约束: 钩子、工具、公式函数、条目过滤器都必须是同步纯函数, 只读 ctx.
 * 历史楼层会被反复重算, 随机数只用 ctx.random(), 三角函数只用 ctx.math, 结果才能逐位一致.
 * 不要在 era:writeDone 里回写变量.
 *
 * 每回合限幅、按等级推算上限、用光的物品移除这类简单规则不写成脚本,
 * 见 index.yaml 的角色卡变量 ERA字段规则. 钩子只做字段规则做不到的事.
 */
import {
  registerEraEntryFilter,
  registerEraExprFn,
  registerEraHook,
  registerEraSchema,
  registerEraTool,
} from '@util/era';
import { Schema } from '../../schema';
import { decideDynamicEntry, type FilterEnv } from '../../共享/条目';
import { attributeModifier, pickWeighted, REEF_TIDE, SHORE_LOOT, tideAt } from '../../共享/规则';
import { normalizeNames, settleFloor } from '../../共享/钩子';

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

/**
 * 过滤器要用、又不在变量里的环境. 每个条目都会调用一次过滤器, 而同一次组织提示词里 ctx 是同一个对象,
 * 按它缓存, 一次生成只读一次设置
 */
const envs = new WeakMap<object, FilterEnv>();
function envOf(ctx: object): FilterEnv {
  let env = envs.get(ctx);
  if (!env) {
    env = { extraUpdate: Era.extra.settings().update };
    envs.set(ctx, env);
  }
  return env;
}

function registerAll() {
  registerEraSchema(Schema);
  registerEraHook('before', '蜃湾.人名归一', normalizeNames);
  // 全卡只有这一个后置钩子. 钩子的名字参与随机数的种子, 发布之后改名会让旧楼重算出不同的天气
  registerEraHook('after', '蜃湾.时间与潮汐', settleFloor);
  registerTools();
  // 自定义公式函数: 模型可以在 $expr 里直接写 加值(主角.身手)
  registerEraExprFn('加值', attributeModifier, {
    params: 1,
    description: '属性加值 = 向下取整((属性 - 10) / 2), 用于自定义检定与伤害公式',
    version: 1,
  });
  // 原生聊天 (酒馆发送按钮、滑动、/trigger) 与分步更新、正文前规划走这个过滤器;
  // 同层界面用 generate() 发起的回合同样运行这个过滤器 (酒馆助手 4.10.0 以上)
  registerEraEntryFilter('蜃湾.动态条目', (entry, ctx) => decideDynamicEntry(entry.name, ctx, envOf(ctx)));
}

$(() => {
  errorCatched(registerAll)();
});
