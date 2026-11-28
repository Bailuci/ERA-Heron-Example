<template>
  <div
    class="app"
    :class="{ omen: data?.世界.阶段 === '异变期', 'is-fullscreen': shellState.viewMode === 'fullscreen' }"
    :style="{ '--story-size': fontSizeCss, '--story-lh': lineHeightCss }"
  >
    <header class="hud">
      <div class="brand">
        <span class="brand-name">蜃湾异闻</span>
        <span v-if="data" class="badge" :class="data.世界.阶段 === '异变期' ? 'badge-omen' : 'badge-calm'">
          {{ data.世界.阶段 }}
        </span>
      </div>

      <div v-if="data" class="hud-facts">
        <span class="hud-pill">第 {{ data.时间.天 }} 天 {{ data.时间.时 }} 时 · {{ data.世界.时段 }}</span>
        <span class="hud-pill">{{ data.世界.天气 }}</span>
        <span class="hud-pill" :title="`潮位 ${data.世界.潮位}`">{{ data.世界.潮况 }} {{ data.世界.潮位 }}</span>
        <span class="hud-pill area">{{ data.世界.区域 }}</span>
        <span class="hud-pill" :class="{ 'lamp-on': data.主角.提灯.点亮 }">
          {{ data.主角.提灯.点亮 ? '🏮 灯亮' : '🕯️ 灯熄' }} {{ data.主角.提灯.油量 }}%
        </span>
      </div>

      <div v-if="data" class="omen-bar" role="meter" :aria-valuenow="data.世界.雾兆" aria-valuemin="0" aria-valuemax="100" aria-label="雾兆">
        <div class="omen-fill" :style="{ width: `${data.世界.雾兆}%` }"></div>
        <span class="omen-mark" style="left: 30%" title="回落平静期阈值 30"></span>
        <span class="omen-mark" style="left: 60%" title="进入异变期阈值 60"></span>
        <span class="omen-text">雾兆 {{ data.世界.雾兆 }}</span>
      </div>

      <div class="hud-controls">
        <div class="typo-group" role="group" aria-label="正文排版调节">
          <button
            v-for="item in FONT_SIZES"
            :key="item.id"
            type="button"
            class="typo-btn"
            :class="{ active: typo.size === item.id }"
            :title="`字号: ${item.label}`"
            @click="setTypo({ size: item.id })"
          >
            {{ item.label }}
          </button>
          <button
            type="button"
            class="typo-btn"
            :class="{ active: typo.spacing === 'relaxed' }"
            title="切换行距 (适中 / 舒展)"
            @click="setTypo({ spacing: typo.spacing === 'relaxed' ? 'normal' : 'relaxed' })"
          >
            {{ typo.spacing === 'relaxed' ? '舒展' : '适中' }}
          </button>
        </div>

        <div class="mode-group" role="group" aria-label="视口模式">
          <button
            type="button"
            class="ghost"
            :class="{ active: shellState.viewMode === 'fullscreen' }"
            title="铺满浏览器窗口 (Esc 可退回嵌入模式)"
            @click="onSetViewMode(shellState.viewMode === 'fullscreen' ? 'embedded' : 'fullscreen')"
          >
            {{ shellState.viewMode === 'fullscreen' ? '退出全屏' : '全屏沉浸' }}
          </button>
          <button
            type="button"
            class="ghost"
            :class="{ active: shellState.viewMode === 'embedded' }"
            title="贴合酒馆聊天栏"
            @click="onSetViewMode('embedded')"
          >
            嵌入栏位
          </button>
          <button
            type="button"
            class="ghost"
            :class="{ active: shellState.nativeFullscreen }"
            title="调用浏览器原生全屏 (Esc 退出)"
            @click="onToggleNativeFullscreen()"
          >
            {{ shellState.nativeFullscreen ? '退出屏显' : '浏览器全屏' }}
          </button>
          <button type="button" class="ghost" title="收起同层界面回到酒馆原生聊天" @click="onSetViewMode('collapsed')">收起</button>
        </div>
      </div>
    </header>

    <div v-if="game.missingFeatures.length || !game.versionOk" class="banner warn">
      当前 ERA 缺少: {{ game.missingFeatures.join('、') || '版本过低' }}。请更新到 ERA-Heron 2.0.4 以上, 否则部分能力不会生效。
    </div>
    <div v-if="game.extraRunning || game.busy" class="banner busy" aria-live="polite">
      <span class="spinner"></span>
      {{ game.extraRunning ? game.extraMessage : STAGE_TEXT[game.stage] }}
    </div>
    <div v-if="eraError" class="banner warn">变量暂时不符合结构: {{ eraError }}</div>

    <main class="layout">
      <section class="story-column" :class="{ hidden_narrow: tab !== 'story' }">
        <StoryPanel />
      </section>
      <aside class="side" :class="{ hidden_narrow: tab === 'story' }">
        <nav class="side-tabs" aria-label="功能面板">
          <button
            v-for="item in SIDE_TABS"
            :key="item.id"
            type="button"
            :class="{ active: sideTab === item.id }"
            @click="openTab(item.id)"
          >
            {{ item.label }}
            <span v-if="item.id === 'quest' && claimable > 0" class="dot">{{ claimable }}</span>
          </button>
        </nav>
        <div class="side-body">
          <template v-if="data">
            <HeroPanel v-if="sideTab === 'hero'" />
            <MapPanel v-else-if="sideTab === 'map'" @open-tab="openTab" />
            <BagPanel v-else-if="sideTab === 'bag'" />
            <PeoplePanel v-else-if="sideTab === 'people'" />
            <QuestPanel v-else-if="sideTab === 'quest'" />
            <ChroniclePanel v-else-if="sideTab === 'chronicle'" />
            <WorkshopPanel v-else />
          </template>
          <p v-else class="muted">等待 ERA 变量…</p>
        </div>
      </aside>
    </main>

    <nav class="bottom-tabs" aria-label="界面分页">
      <button type="button" :class="{ active: tab === 'story' }" @click="tab = 'story'">剧情</button>
      <button
        v-for="item in SIDE_TABS"
        :key="item.id"
        type="button"
        :class="{ active: tab !== 'story' && sideTab === item.id }"
        @click="openTab(item.id)"
      >
        {{ item.short }}<span v-if="item.id === 'quest' && claimable > 0" class="dot">{{ claimable }}</span>
      </button>
    </nav>

    <div class="notices" aria-live="polite">
      <button v-for="notice in game.notices" :key="notice.id" type="button" class="notice" :class="notice.kind" @click="game.dismiss(notice.id)">
        {{ notice.text }}
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { ViewMode } from '../index';
import { STAGE_TEXT, useEraStore, useGameStore } from '../store';
import BagPanel from './BagPanel.vue';
import ChroniclePanel from './ChroniclePanel.vue';
import HeroPanel from './HeroPanel.vue';
import MapPanel from './MapPanel.vue';
import PeoplePanel from './PeoplePanel.vue';
import QuestPanel from './QuestPanel.vue';
import StoryPanel from './StoryPanel.vue';
import WorkshopPanel from './WorkshopPanel.vue';

defineProps<{
  shellState: {
    viewMode: ViewMode;
    lastOpen: 'fullscreen' | 'embedded';
    nativeFullscreen: boolean;
  };
  onSetViewMode: (mode: ViewMode) => void;
  onToggleNativeFullscreen: () => void;
}>();

const game = useGameStore();
const { data, error: eraError } = storeToRefs(useEraStore());

const SIDE_TABS = [
  { id: 'hero', label: '角色', short: '角色' },
  { id: 'map', label: '地图', short: '地图' },
  { id: 'bag', label: '背包', short: '背包' },
  { id: 'people', label: '人情', short: '人情' },
  { id: 'quest', label: '任务', short: '任务' },
  { id: 'chronicle', label: '记事', short: '记事' },
  { id: 'workshop', label: '工坊', short: '工坊' },
] as const;
type SideTab = (typeof SIDE_TABS)[number]['id'];

const sideTab = ref<SideTab>('hero');
/** 窄屏下的当前页; 宽屏时剧情与侧栏并排显示 */
const tab = ref<'story' | 'side'>('story');
function openTab(id: SideTab) {
  sideTab.value = id;
  tab.value = 'side';
}

const TYPO_KEY = 'xinwan:typography';
const FONT_SIZES = [
  { id: 'sm', label: '小', px: '14px' },
  { id: 'md', label: '中', px: '15.5px' },
  { id: 'lg', label: '大', px: '17.5px' },
] as const;
type FontSizeId = (typeof FONT_SIZES)[number]['id'];

function readTypo(): { size: FontSizeId; spacing: 'normal' | 'relaxed' } {
  try {
    const raw = localStorage.getItem(TYPO_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        size: parsed.size === 'sm' || parsed.size === 'lg' ? parsed.size : 'md',
        spacing: parsed.spacing === 'relaxed' ? 'relaxed' : 'normal',
      };
    }
  } catch {
    // 忽略
  }
  return { size: 'md', spacing: 'normal' };
}

const typo = ref(readTypo());
function setTypo(patch: Partial<{ size: FontSizeId; spacing: 'normal' | 'relaxed' }>) {
  typo.value = { ...typo.value, ...patch };
  try {
    localStorage.setItem(TYPO_KEY, JSON.stringify(typo.value));
  } catch {
    // 忽略
  }
}

const fontSizeCss = computed(() => FONT_SIZES.find(item => item.id === typo.value.size)?.px ?? '15.5px');
const lineHeightCss = computed(() => (typo.value.spacing === 'relaxed' ? '2.15' : '1.85'));

const claimable = computed(() => Object.values(data.value?.任务 ?? {}).filter(quest => quest.状态 === '可领取').length);

onMounted(() => {
  game.init().catch(error => {
    console.error('[蜃湾界面] 初始化失败', error);
    game.notify('error', `界面初始化失败: ${error?.message ?? error}`);
  });
});
</script>
