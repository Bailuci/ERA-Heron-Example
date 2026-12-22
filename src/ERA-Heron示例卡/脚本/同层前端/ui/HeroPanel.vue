<template>
  <div v-if="data" class="panel">
    <h3>
      {{ userName }}
      <small class="muted">{{ data.主角.身份 }} · {{ data.主角._出身 }}</small>
    </h3>

    <div class="card">
      <div class="meter">
        <div class="meter-head">
          <span>生命</span>
          <span>{{ data.主角.生命 }} / {{ data.主角.生命上限 }}</span>
        </div>
        <div class="bar"><div class="fill hp" :style="{ width: pct(data.主角.生命, data.主角.生命上限) }"></div></div>
      </div>

      <div class="meter">
        <div class="meter-head">
          <span>心力</span>
          <span>{{ data.主角.心力 }} / {{ data.主角.心力上限 }}</span>
        </div>
        <div class="bar"><div class="fill mind" :style="{ width: pct(data.主角.心力, data.主角.心力上限) }"></div></div>
      </div>

      <div class="meter">
        <div class="meter-head">
          <span>历练 (等级 {{ data.主角.等级 }})</span>
          <span>{{ data.主角.历练 }} / {{ data.主角.等级 * 30 }}</span>
        </div>
        <div class="bar"><div class="fill xp" :style="{ width: pct(data.主角.历练, data.主角.等级 * 30) }"></div></div>
      </div>

      <div class="meter" style="margin-bottom: 0">
        <div class="meter-head">
          <span>提灯油量</span>
          <span :class="{ 'warn-text': data.主角.提灯.油量 <= 15 }">{{ data.主角.提灯.油量 }} / 100</span>
        </div>
        <div class="bar"><div class="fill oil" :style="{ width: pct(data.主角.提灯.油量, 100) }"></div></div>
      </div>
    </div>

    <dl class="stats">
      <div v-for="key in ['身手', '潮感', '口才'] as const" :key="key">
        <dt>{{ key }}</dt>
        <dd>{{ data.主角[key] }} <small class="muted">({{ signed(attributeModifier(data.主角[key])) }})</small></dd>
      </div>
      <div>
        <dt>铜钱</dt>
        <dd>{{ data.主角.铜钱 }} 文</dd>
      </div>
    </dl>

    <h4>随身提灯</h4>
    <div class="card lamp-row">
      <div>
        <span :class="{ lit: data.主角.提灯.点亮 }">{{ data.主角.提灯.点亮 ? '🏮 正点亮着' : '🕯️ 当前熄灭' }}</span>
        <p class="muted" style="font-size: 12px">
          点亮后潮感检定 +2，压制夜间雾兆；每过 1 时辰耗油 4（开关从下一楼起计费）。
        </p>
      </div>
      <button type="button" class="chip" :class="{ accent: data.主角.提灯.点亮 }" :disabled="game.busy" @click="game.toggleLamp()">
        {{ data.主角.提灯.点亮 ? '吹熄' : '点灯' }}
      </button>
    </div>

    <h4>身体与精神状态</h4>
    <div v-if="data.主角.状态.length" class="tags">
      <span v-for="tag in data.主角.状态" :key="tag" class="tag bad" :title="STATUS_HINTS[tag] ?? ''">
        {{ tag }}<template v-if="STATUS_HINTS[tag]"> · {{ STATUS_HINTS[tag] }}</template>
      </span>
    </div>
    <p v-else class="muted">神清气定，无异常状态</p>

    <button type="button" class="primary wide" :disabled="game.busy || !game.canRest" @click="game.rest()">
      休整一夜 (灯塔岬或守潮会, 一天一次)
    </button>

    <h4>公式与派生规则 (只读)</h4>
    <details class="card">
      <summary class="muted" style="cursor: pointer">展开查看变量公式与检定规则</summary>
      <div class="formula-list" style="margin-top: 8px">
        <div class="formula-item">
          <div><strong>加值(属性)</strong> · <code>floor((属性 - 10) / 2)</code></div>
          <small class="muted">通过 registerEraExprFn 注册，检定与公式共用。</small>
        </div>
        <div class="formula-item">
          <div><strong>公式.讨价(a, b)</strong> · <code>{{ data.公式.讨价 }}</code></div>
          <small class="muted">a=标价，b=苏阿满好感 (最多五折)。</small>
        </div>
        <div class="formula-item">
          <div><strong>公式.赶海收成(a)</strong> · <code>{{ data.公式.赶海收成 }}</code></div>
          <small class="muted">a=潮感；受 $meta.updatable:false 保护。</small>
        </div>
        <div class="formula-item">
          <div><strong>公式.受寒损耗(a, b)</strong> · <code>{{ data.公式.受寒损耗 }}</code></div>
          <small class="muted">a=雾浓度 0~3，b=提灯是否点亮 (1/0)。</small>
        </div>
        <div class="formula-item">
          <div><strong>派生上限</strong> · <code>生命上限 = 60 + 等级×10</code> · <code>心力上限 = 40 + 等级×5</code></div>
          <small class="muted">写在角色卡变量 ERA字段规则 里，每一楼自动计算。</small>
        </div>
      </div>
    </details>
  </div>
</template>

<script setup lang="ts">
import { attributeModifier, STATUS_HINTS } from '../../../共享/规则';
import { useEraStore, useGameStore } from '../store';

const game = useGameStore();
// 变量里的 _姓名 是固定的“你”, 界面显示酒馆里的人设名
const userName = SillyTavern.name1 || '你';
const { data } = storeToRefs(useEraStore());
const pct = (value: number, max: number) => `${max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0}%`;
const signed = (value: number) => (value >= 0 ? `+${value}` : String(value));
</script>
