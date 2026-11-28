<template>
  <div class="panel">
    <h3>记事与时间线</h3>
    <p class="muted" style="font-size: 12.5px">
      点击任意历史剧情楼，调用 <code>Era.getVarsAt</code> 读取那一回合定格的变量快照，并与当前状态高亮对比。
    </p>

    <div class="floor-chips">
      <button
        v-for="floor in storyFloors"
        :key="floor.id"
        type="button"
        class="chip"
        :class="{ active: selected === floor.id }"
        :title="excerptOf(floor.story)"
        @click="select(floor.id)"
      >
        {{ floor.id === 0 ? '#0 开场' : `#${floor.id} 回合${Math.ceil(floor.id / 2)}` }}
      </button>
    </div>

    <p v-if="error" class="bad">{{ error }}</p>

    <div v-if="rows.length" class="card">
      <div class="row-between" style="margin-bottom: 6px">
        <strong>当时 (#{{ selected }}) 与现在对照</strong>
        <small class="muted">高亮行表示与当前有变化</small>
      </div>
      <table class="snapshot">
        <thead>
          <tr>
            <th>项目</th>
            <th>当时 (#{{ selected }})</th>
            <th>现在</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in rows" :key="row.label" :class="{ changed: row.then !== row.now }">
            <th scope="row">{{ row.label }}</th>
            <td>{{ row.then }}</td>
            <td>{{ row.now }}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <template v-if="selected !== null">
      <h4>修订第 {{ selected }} 楼的正文</h4>
      <p class="muted" style="font-size: 12px; margin-bottom: 6px">
        只改剧情文字；指令块与 ERA 记录会经 <code>Era.keepMessageKey</code> 原样保留，保存时调用 <code>Era.setMessageText</code> 重算。
      </p>
      <textarea v-model="revision" rows="5" aria-label="修订剧情文字"></textarea>
      <div class="item-actions" style="margin-top: 8px">
        <button type="button" class="chip" @click="togglePreview">{{ preview ? '收起预览' : '预览实际写入内容' }}</button>
        <button type="button" class="chip accent" :disabled="game.busy || !revision.trim()" @click="save">保存修订</button>
      </div>
      <pre v-if="preview" class="preview" style="margin-top: 8px">{{ preview }}</pre>
    </template>
  </div>
</template>

<script setup lang="ts">
import { useEraStore, useGameStore } from '../store';

const game = useGameStore();
const { raw } = storeToRefs(useEraStore());
const storyFloors = computed(() => game.floors.filter(floor => floor.role === 'assistant'));

const selected = ref<number | null>(null);
const snapshot = ref<any>(null);
const error = ref('');
const revision = ref('');
const preview = ref('');

const excerptOf = (text: string) => text.replace(/\s+/g, ' ').slice(0, 32);

function describe(stat: any): { label: string; value: string }[] {
  if (!stat?.世界) {
    return [];
  }
  const bag = Object.entries<any>(stat.背包 ?? {}).map(([name, item]) => `${name}×${item.数量}`);
  return [
    { label: '时间', value: `第 ${stat.时间.天} 天 ${stat.时间.时} 时` },
    { label: '地点', value: stat.世界.区域 },
    { label: '天气与潮', value: `${stat.世界.天气} · ${stat.世界.潮况} ${stat.世界.潮位}` },
    { label: '阶段', value: `${stat.世界.阶段} (雾兆 ${stat.世界.雾兆})` },
    { label: '生命 / 心力', value: `${stat.主角.生命} / ${stat.主角.心力}` },
    { label: '铜钱', value: `${stat.主角.铜钱} 文` },
    { label: '提灯', value: `${stat.主角.提灯?.点亮 ? '亮' : '熄'} · 油 ${stat.主角.提灯?.油量 ?? 0}` },
    { label: '状态', value: (stat.主角.状态 ?? []).join('、') || '无' },
    { label: '背包', value: bag.join('、') || '空' },
  ];
}

const rows = computed(() => {
  const then = describe(snapshot.value);
  const now = describe(raw.value);
  return then.map((row, i) => ({ label: row.label, then: row.value, now: now[i]?.value ?? '—' }));
});

async function select(message_id: number) {
  selected.value = message_id;
  preview.value = '';
  error.value = '';
  revision.value = game.floors.find(floor => floor.id === message_id)?.story ?? '';
  try {
    snapshot.value = await game.snapshotAt(message_id);
  } catch (e) {
    snapshot.value = null;
    error.value = String((e as { message?: unknown })?.message ?? e);
  }
}

function togglePreview() {
  if (preview.value || selected.value === null) {
    preview.value = '';
    return;
  }
  try {
    preview.value = game.previewRevision(selected.value, revision.value).stored;
  } catch (e) {
    error.value = String((e as { message?: unknown })?.message ?? e);
  }
}

async function save() {
  if (selected.value !== null && (await game.reviseFloor(selected.value, revision.value))) {
    await select(selected.value);
  }
}

// 楼层增删后, 选中的楼可能不存在了
watch(
  () => game.floors.length,
  () => {
    if (selected.value !== null && !game.floors.some(floor => floor.id === selected.value)) {
      selected.value = null;
      snapshot.value = null;
    }
  },
);
</script>
