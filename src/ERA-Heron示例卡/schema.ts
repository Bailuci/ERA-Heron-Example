// 《蜃湾异闻》变量结构 (ERA-Heron).
//
// 写法要点 (给拆卡的作者):
// 1. 幂等: parse(parse(x)) 必须等于 parse(x). ERA 会反复重算历史楼层.
// 2. 数字只接受数字和纯数字文本. 不用 z.coerce.number(), 它会把 null、空文本、true 变成 0 或 1.
// 3. “能自动修正”的范围用 clamp (夹住); “不能发生”的值用 min (拒绝). 例如铜钱透支必须被拒绝,
//    否则界面里的购买会悄悄变成“花光所有钱”.
// 4. describe() 的内容会经 {{ERA-schema}} 告诉模型; transform 里的范围模型看不到, 要写进 describe.
// 5. 每回合涨跌多少、只写一次、按公式推算这类规则不写在结构里, 见 index.yaml 的角色卡变量 ERA字段规则;
//    它们会自动附在 {{ERA-schema}} 后面告诉模型, 这里的 describe 不用再重复.
// 6. 钩子自己记的账放 _ledger, 不和给模型看的字段混在一起.
// 7. .meta({ era }) 由 `pnpm era-init` 写成初始值里的 $meta.

const AREA_VALUES = ['灯塔岬', '鱼市', '沉钟礁', '守潮会'] as const;

/** 严格数字 */
const Num = z.union([
  z.number(),
  z
    .string()
    .trim()
    .regex(/^[+-]?\d+(\.\d+)?$/)
    .transform(Number),
]);
/** 超出范围时夹住的整数 */
const Clamped = (min: number, max: number) => Num.transform(value => _.clamp(Math.round(value), min, max));
/** 低于下限时拒绝整条修改的整数 */
const AtLeast = (min: number, message: string) =>
  Num.transform(value => Math.round(value)).pipe(z.number().min(min, message));
/** 文本; 模型有时会写成数字 */
const Text = z.union([z.string(), z.number().transform(String)]);

const Item = z.looseObject({
  数量: AtLeast(0, '数量不能为负').describe('持有数量, 不能为负'),
  类别: z.enum(['消耗品', '工具', '回潮物', '信物', '杂物']).prefault('杂物'),
  备注: Text.prefault(''),
});

const Person = z.looseObject({
  好感: Clamped(-100, 100).prefault(0).describe('-100~100'),
  印象: Text.prefault('素未谋面').describe('这个人此刻对主角的看法, 一句话'),
  初见: Text.prefault('').describe('第一次见面是什么时候、在哪里, 例如 第1天傍晚, 鱼市'),
  所在: z.enum([...AREA_VALUES, '不明']).prefault('不明'),
  见过: z.boolean().prefault(false),
});

const QUEST_REWARD_MAX = 80;

const Quest = z.looseObject({
  状态: z.enum(['未接', '进行中', '可领取', '已完成']).prefault('未接').describe('可领取由系统在进度达标时设置'),
  进度: AtLeast(0, '进度不能为负').prefault(0),
  目标: AtLeast(1, '目标至少为 1').prefault(1),
  酬劳: Clamped(0, QUEST_REWARD_MAX).prefault(0),
  简述: Text.prefault(''),
});

export const Schema = z.looseObject({
  世界: z
    .looseObject({
      区域: z.enum(AREA_VALUES).describe('主角当前所在区域, 换地点时修改'),
      阶段: z.enum(['平静期', '异变期']).describe('由系统按雾兆切换, 不要直接修改'),
      雾兆: Clamped(0, 100).describe('0~100, 异变的强弱; 剧情里出现雾影、应声、失忆时增加'),
      时段: z.enum(['清晨', '白天', '黄昏', '深夜']).describe('系统按时辰推算, 不要修改'),
      天气: z.enum(['晴', '薄雾', '细雨', '大雾', '风暴']).describe('换日时系统抽取'),
      潮位: Num.describe('-1~1, 系统按时间推算, 不要修改'),
      潮况: z.enum(['涨潮', '高潮', '退潮', '低潮']).describe('系统推算, 不要修改'),
    })
    .meta({ era: { necessary: 'self' }, description: '世界状态' }),
  时间: z
    .looseObject({
      天: AtLeast(1, '天数从 1 开始'),
      时: AtLeast(0, '时辰不能为负').describe('0~23; 直接累加经过的小时数, 超过 23 由系统进位'),
      休整日: Num.prefault(0).describe('最近一次休整的天数, 由界面记录'),
    })
    .meta({ era: { necessary: 'self' } }),
  主角: z
    .looseObject({
      _姓名: Text.describe('只读'),
      _出身: Text.describe('只读'),
      身份: Text.describe('当前别人怎么称呼主角'),
      等级: Clamped(1, 20).describe('由系统按历练提升'),
      历练: AtLeast(0, '历练不能为负').describe('检定时由工具增加, 剧情中的重要经历可加 5~15'),
      生命: Clamped(0, 999).describe('超过上限由系统压回'),
      生命上限: Clamped(1, 999).describe('按等级推算'),
      心力: Clamped(0, 999).describe('被雾影搅扰、受惊时下降'),
      心力上限: Clamped(1, 999).describe('按等级推算'),
      身手: Clamped(1, 20).describe('1~20'),
      潮感: Clamped(1, 20).describe('1~20, 察觉潮与雾的能力'),
      口才: Clamped(1, 20).describe('1~20'),
      铜钱: AtLeast(0, '铜钱不能为负').describe('不能透支'),
      状态: z.array(Text).prefault([]).describe('状态标签, 如 寒颤、湿冷、困倦; 用 VariablePatch 增删'),
      提灯: z.looseObject({
        点亮: z.boolean().describe('开关用 VariablePatch 的 toggle'),
        油量: Clamped(0, 100).describe('0~100; 点着时每过一小时系统扣 4'),
      }),
    })
    .meta({ era: { necessary: 'self' }, description: '玩家角色' }),
  背包: z
    .record(z.string().describe('物品名'), Item)
    .prefault({})
    .meta({ era: { necessary: 'self' }, description: '随身物品, 键是物品名' }),
  人物: z.record(z.string().describe('人名'), Person).prefault({}),
  任务: z.record(z.string().describe('任务名'), Quest).prefault({}),
  公式: z
    .looseObject({
      讨价: Text.describe('call() 参数: a=标价, b=苏阿满好感'),
      赶海收成: Text.describe('call() 参数: a=潮感'),
      受寒损耗: Text.describe('call() 参数: a=雾的浓度 0~3, b=提灯是否点亮 (1 或 0)'),
    })
    .meta({ era: { updatable: false }, description: '作者定义的公式, 不可修改' }),
  // 程序账本: 只给钩子和条目过滤器用. 下划线开头加上脚本设置“下划线只读”, 模型写不进来
  _ledger: z
    .looseObject({
      已结算: Num.prefault(-1).describe('上次结算到的时刻, 天*24+时'),
      点灯: z.boolean().prefault(false).describe('上次结算时提灯是否点着'),
      本回合: z.array(Text).prefault([]).describe('这一楼里系统结算了什么'),
    })
    .prefault({})
    .describe('系统账本, 不要修改'),
});
export type Schema = z.output<typeof Schema>;
