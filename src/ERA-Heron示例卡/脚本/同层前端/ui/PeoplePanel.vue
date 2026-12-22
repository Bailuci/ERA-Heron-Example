<template>
  <div v-if="data" class="panel">
    <h3>人物与人情</h3>
    <ul class="people">
      <li v-for="[name, person] in people" :key="name">
        <div class="npc-head">
          <div class="npc-seal" aria-hidden="true">{{ person.见过 ? name.slice(0, 1) : '？' }}</div>
          <div class="item-info">
            <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap">
              <strong>{{ person.见过 ? name : '尚未结识' }}</strong>
              <span class="tag">{{ person.所在 }}</span>
              <span v-if="person.见过" class="tag accent">{{ attitudeLabel(person.好感) }}</span>
            </div>
            <small class="muted">
              {{ person.见过 ? person.印象 : `听说常在${person.所在}一带出没` }}
            </small>
          </div>
        </div>

        <template v-if="person.见过">
          <div class="favor" :title="`好感 ${person.好感} (-100~100)`">
            <span class="muted">好感</span>
            <div class="favor-bar">
              <div
                class="favor-fill"
                :class="{ negative: person.好感 < 0 }"
                :style="{ width: `${Math.min(100, Math.abs(person.好感))}%` }"
              ></div>
            </div>
            <strong>{{ person.好感 }}</strong>
          </div>
          <small v-if="person.初见" class="muted">初见：{{ person.初见 }}</small>
          <small class="muted">{{ clueHint(name, person.好感) }}</small>
        </template>
      </li>
    </ul>
  </div>
</template>

<script setup lang="ts">
import { useEraStore } from '../store';

const { data } = storeToRefs(useEraStore());
const people = computed(() => Object.entries(data.value?.人物 ?? {}));

function attitudeLabel(favor: number): string {
  if (favor >= 50) return '生死托付';
  if (favor >= 30) return '颇为信重';
  if (favor >= 15) return '熟稔照应';
  if (favor >= 0) return '点头之交';
  if (favor >= -25) return '心存芥蒂';
  return '冷眼防备';
}

function clueHint(name: string, favor: number): string {
  if (name === '崔望潮') {
    if (favor >= 50) return '已对你敞开心扉：若持有钟舌实据，可直问七年前灯下旧事。';
    if (favor >= 40) return '已承认墙上划掉的名字，但仍瞒着潮钟真正去向（好感 50+ 且持实物才肯吐实）。';
    if (favor >= 15) return '肯让你上灯室搭手，或许能借值房墙痕或添油再套近乎。';
    return '戒心尚重：试着帮他照料大灯或共抗夜雾。';
  }
  if (name === '苏阿满') {
    if (favor >= 40) return '足够信你：可追问她贴身鱼篓底究竟藏了什么物件。';
    if (favor >= 15) return '买货已肯让价，也愿意聊聊鱼市张阿婆等街坊旧事。';
    return '对公家人带着三分警惕：多照顾生意或帮她一把再套话。';
  }
  if (name === '季问渠') {
    if (favor >= 30) return '已肯搬出柜底密档：不妨对照失名册与潮钟停响的月份。';
    if (favor >= 15) return '能翻看前厅潮表，可问问长老们为何迟迟不肯重铸潮钟。';
    return '公事公办：替他核实「失名册」三条线索最易赢得看重。';
  }
  return '随着往来深浅，或许能听见更多未曾出口的话。';
}
</script>
