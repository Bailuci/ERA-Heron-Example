<template>
  <div v-if="data" class="panel">
    <h3>蜃湾港水文与方位</h3>

    <div class="tide-card">
      <div class="tide-track" :title="`当前潮位 ${data.世界.潮位}`">
        <div class="tide-water" :style="{ height: `${Math.round(((data.世界.潮位 + 1) / 2) * 100)}%` }"></div>
        <div class="tide-reef" :style="{ bottom: `${Math.round(((REEF_TIDE + 1) / 2) * 100)}%` }"></div>
      </div>
      <div class="item-info">
        <strong>{{ data.世界.潮况 }} · 潮位 {{ data.世界.潮位 }}</strong>
        <small class="muted">虚线 (-0.2) 以下沉钟礁露出。约 12.4 小时涨落一轮。</small>
        <small :class="reefOpenOnArrival ? 'good' : 'warn-text'">上礁时机: {{ nextLowTide }}</small>
        <small class="muted">现在位置: {{ data.世界.区域 }} ({{ data.世界.时段 }} · {{ data.世界.天气 }})</small>
      </div>
    </div>

    <div class="harbor-map" aria-label="蜃湾港交互方位图">
      <button
        v-for="node in MAP_NODES"
        :key="node.area"
        type="button"
        class="area-card"
        :class="[
          node.spanClass,
          {
            here: data.世界.区域 === node.area,
            closed: node.area === '沉钟礁' && !reefOpenOnArrival,
          },
        ]"
        :disabled="game.busy || data.世界.区域 === node.area"
        @click="game.travel(node.area)"
      >
        <div class="area-head">
          <strong>{{ node.dir }} · {{ node.area }}</strong>
          <span v-if="data.世界.区域 === node.area" class="tag accent">所在</span>
        </div>
        <span>{{ node.desc }}</span>
        <div v-if="peopleAt(node.area).length" class="tags">
          <span v-for="person in peopleAt(node.area)" :key="person" class="tag">{{ person }}</span>
        </div>
        <small v-if="data.世界.区域 === node.area">你正站在这里</small>
        <small v-else-if="node.area === '沉钟礁' && !reefOpenOnArrival" class="bad">1 时辰后潮位 {{ arrivalTide }}，礁盘未露</small>
        <small v-else>动身前往 (+1 时辰)</small>
      </button>
    </div>

    <h4>此处可用行动</h4>
    <div class="here-actions">
      <template v-if="data.世界.区域 === '灯塔岬'">
        <button type="button" class="chip" :disabled="game.busy || !data.背包.鱼油" @click="game.feedBeacon()">
          给大灯添油 (耗 1 鱼油 · 雾兆 -6)
        </button>
        <button type="button" class="chip" :disabled="game.busy || !game.canRest" @click="game.rest()">
          灯塔值房过夜 (1 日 1 次 · 雾兆 -10)
        </button>
      </template>

      <template v-else-if="data.世界.区域 === '鱼市'">
        <button type="button" class="chip accent" @click="emit('openTab', 'bag')">逛苏阿满的摊子 (打开背包/买货)</button>
      </template>

      <template v-else-if="data.世界.区域 === '守潮会'">
        <button type="button" class="chip accent" @click="emit('openTab', 'bag')">上交回潮物 (打开背包/换钱)</button>
        <button type="button" class="chip" @click="emit('openTab', 'quest')">查失名册与领赏 (打开任务)</button>
        <button type="button" class="chip" :disabled="game.busy || !game.canRest" @click="game.rest()">
          后间长凳过夜 (1 日 1 次)
        </button>
      </template>

      <template v-else-if="data.世界.区域 === '沉钟礁'">
        <button
          type="button"
          class="chip accent"
          :disabled="game.busy || data.世界.潮位 > REEF_TIDE"
          @click="game.sendAction('我弯腰在礁缝里赶海, 翻找潮水送回来的东西。')"
        >
          赶海拾遗 (交给剧情, 由工具结算)
        </button>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { REEF_TIDE, tideAt, type Area } from '../../../共享/规则';
import { useEraStore, useGameStore } from '../store';

const emit = defineEmits<{ openTab: ['bag' | 'quest'] }>();

const MAP_NODES: { area: Area; dir: string; desc: string; spanClass: string }[] = [
  { area: '灯塔岬', dir: '北端', desc: '三层石灯塔、哑钟与值房', spanClass: 'map-node-north' },
  { area: '守潮会', dir: '西头', desc: '水文潮表、回潮物账桌与失名册', spanClass: '' },
  { area: '鱼市', dir: '中东', desc: '石阶木摊、渔船泊位与灯油铺', spanClass: '' },
  { area: '沉钟礁', dir: '城南', desc: '低潮黑礁盘，赶海拾取回潮物', spanClass: 'map-node-south' },
];

const game = useGameStore();
const { data } = storeToRefs(useEraStore());

function peopleAt(area: Area): string[] {
  return Object.entries(data.value?.人物 ?? {})
    .filter(([, person]) => person.所在 === area)
    .map(([name, person]) => (person.见过 ? name : '有人在此'));
}

/** 路上要走一个时辰, 能不能上礁看到达时的潮位 (与钩子同一条潮汐公式) */
const reefOpenAt = (hour: number) => tideAt(hour + 1, Math) <= REEF_TIDE;
const nowHour = computed(() => (data.value ? data.value.时间.天 * 24 + data.value.时间.时 : 0));
const arrivalTide = computed(() => tideAt(nowHour.value + 1, Math));
const reefOpenOnArrival = computed(() => reefOpenAt(nowHour.value));
const nextLowTide = computed(() => {
  if (!data.value) {
    return '—';
  }
  for (let hour = nowHour.value; hour < nowHour.value + 48; hour++) {
    if (reefOpenAt(hour)) {
      return hour === nowHour.value ? '现在动身正赶得上落潮' : `第 ${Math.floor(hour / 24)} 天 ${hour % 24} 时动身可上礁`;
    }
  }
  return '两日内没有合适低潮';
});
</script>
