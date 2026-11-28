<template>
  <div class="story">
    <div ref="scroller" class="story-scroll">
      <div class="story-inner">
        <div v-if="game.floors.length === 1 && game.openingCount > 1" class="openings">
          <span class="muted">开局选择</span>
          <button
            v-for="index in game.openingCount"
            :key="index"
            type="button"
            class="chip"
            :class="{ active: game.openingIndex === index - 1 }"
            :disabled="game.busy"
            @click="game.switchOpening(index - 1)"
          >
            {{ OPENING_NAMES[index - 1] ?? `开场 ${index}` }}
          </button>
          <span class="muted" style="font-size: 12px; margin-left: auto">
            {{ game.openingIndex === 0 ? '鱼市 · 平静期' : '灯塔岬 · 异变期' }}
          </span>
        </div>

        <button v-if="hiddenCount > 0" type="button" class="link earlier" @click="shown += PAGE">
          显示更早的 {{ Math.min(PAGE, hiddenCount) }} 楼
        </button>

        <template v-for="(floor, idx) in visibleFloors" :key="floor.id">
          <div v-if="floor.role === 'user' && idx > 0" class="chapter-divider">
            第 {{ Math.ceil(floor.id / 2) }} 回合
          </div>

          <article class="floor" :class="floor.role">
            <header class="floor-head">
              <span class="floor-role">
                {{ floor.role === 'user' ? '你的行动' : floor.id === 0 ? '开场 · 蜃湾入港' : '雾港见闻' }}
              </span>
              <span>#{{ floor.id }}</span>
            </header>
            <p v-for="(line, i) in paragraphs(floor.story)" :key="i">{{ line }}</p>
            <div v-if="floor.plan" class="plan-line">正文前结算: {{ floor.plan }}</div>
          </article>
        </template>

        <article v-if="game.streaming" class="floor assistant streaming">
          <header class="floor-head">
            <span class="floor-role">雾港见闻</span>
            <span>生成中…</span>
          </header>
          <p v-for="(line, i) in paragraphs(game.streaming)" :key="i">{{ line }}</p>
        </article>

        <section v-if="game.latestTools.length" class="receipts" aria-label="本回合结算">
          <div v-for="(call, i) in game.latestTools" :key="i" class="receipt" :class="{ failed: !call.ok }">
            <template v-if="call.ok && call.name === '检定'">
              <strong>{{ call.result.项目 }}检定 · {{ call.result.结果 }}</strong>
              <span>
                d20={{ call.result.骰点 }} {{ signed(call.result.加值) }}
                <template v-if="call.result.灯光">灯 {{ signed(call.result.灯光) }}</template>
                <template v-if="call.result.状态修正">状态 {{ call.result.状态修正 }}</template>
                = {{ call.result.合计 }} / 难度 {{ call.result.难度 }}
              </span>
              <span v-if="call.result.损失" class="bad">{{ call.result.损失 }}</span>
            </template>
            <template v-else-if="call.ok && call.name === '赶海'">
              <strong>赶海 {{ call.result.用时 }} 个时辰</strong>
              <span>拾到: {{ call.result.收获.join('、') || '什么也没有' }}</span>
            </template>
            <template v-else>
              <strong>{{ call.name }} 没有生效</strong>
              <span class="bad">{{ call.error }}</span>
            </template>
          </div>
        </section>

        <details v-if="game.latestIssues.length" class="issues">
          <summary>本回合有 {{ game.latestIssues.length }} 处指令没有生效</summary>
          <ul>
            <li v-for="issue in game.latestIssues" :key="issue">{{ issue }}</li>
          </ul>
        </details>
      </div>
    </div>

    <div class="composer">
      <div class="composer-inner">
        <div v-if="game.planCard && game.planCard.summary" class="plan-card">
          <strong>正文前结算:</strong> {{ game.planCard.summary }}
        </div>
        <div v-if="game.confirmDiscard" class="plan-card failed" role="alert">
          这一楼上有 {{ game.confirmDiscard.count }} 项界面操作 (买卖、移动、领赏或休整),
          {{ game.confirmDiscard.kind === 'reroll' ? '重写' : '撤销' }}会把它们一起撤掉。
          <button
            type="button"
            class="chip accent"
            @click="game.confirmDiscard.kind === 'reroll' ? game.reroll(true) : game.undoTurn(true)"
          >
            仍然继续
          </button>
          <button type="button" class="chip" @click="game.confirmDiscard = null">取消</button>
        </div>
        <div v-if="game.planFailed" class="plan-card failed">
          正文前规划失败: {{ game.planFailed.reason }}
          <button type="button" class="chip" @click="game.sendAction(game.planFailed.action, true)">跳过结算直接发送</button>
        </div>
        <div v-if="game.unanswered" class="plan-card">
          上一个行动还没有回复。
          <button type="button" class="chip" @click="game.completeLastTurn()">补写回复</button>
          <button type="button" class="chip" @click="game.undoTurn()">撤销本回合</button>
        </div>

        <div v-if="game.options.length && !game.busy && !game.unanswered" class="quick">
          <button v-for="option in game.options" :key="option" type="button" class="chip" @click="game.sendAction(option)">
            {{ option }}
          </button>
        </div>

        <div v-if="sceneActions.length && !game.busy && !game.unanswered" class="scene-quick">
          <span class="scene-label">此处常行:</span>
          <button
            v-for="item in sceneActions"
            :key="item.label"
            type="button"
            class="chip scene"
            :title="item.text"
            @click="game.draft = item.text"
          >
            {{ item.label }}
          </button>
        </div>

        <form class="input-row" @submit.prevent="submit">
          <textarea
            v-model="game.draft"
            rows="2"
            placeholder="写下你的行动… (Enter 发送, Shift+Enter 换行; 点击上方“此处常行”可先填入编辑)"
            aria-label="行动输入"
            @focus="game.refresh()"
            @keydown.enter.exact.prevent="submit"
          ></textarea>
          <button v-if="game.busy && game.stage === 'generating'" type="button" class="primary danger" @click="game.stop()">停止</button>
          <button v-else type="submit" class="primary" :disabled="game.busy || !game.draft.trim() || game.unanswered">行动</button>
        </form>

        <div class="turn-tools">
          <span class="muted">
            {{ game.settings.plan ? '正文前规划开' : '规划关' }} · {{ game.settings.extra ? '分步更新开' : '随 AI 输出' }}
          </span>
          <button
            type="button"
            class="link"
            :disabled="game.busy || game.lastFloor?.role !== 'assistant' || game.floors.length < 3"
            @click="game.reroll()"
          >
            重写本回合
          </button>
          <button type="button" class="link" :disabled="game.busy || game.floors.length < 2" @click="game.undoTurn()">
            撤销本回合
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { REEF_TIDE } from '../../../共享/规则';
import { useEraStore, useGameStore } from '../store';

const OPENING_NAMES = ['渡口来人', '灯下学徒'];
const game = useGameStore();
const { data } = storeToRefs(useEraStore());

/** 只渲染最近的若干楼, 长聊天不卡 */
const PAGE = 40;
const shown = ref(PAGE);
const visibleFloors = computed(() => game.floors.slice(-shown.value));
const hiddenCount = computed(() => game.floors.length - visibleFloors.value.length);

const paragraphs = (text: string) => text.split(/\n+/).filter(line => line.trim());
const signed = (value: number) => (value >= 0 ? `+${value}` : String(value));

/** 根据当前区域、阶段与潮汐生成场景化行动建议（填入输入框供编辑或直接发送） */
const sceneActions = computed(() => {
  const world = data.value?.世界;
  const hero = data.value?.主角;
  if (!world || !hero) {
    return [];
  }
  const list: { label: string; text: string }[] = [];
  if (world.区域 === '鱼市') {
    list.push({ label: '找苏阿满搭话', text: '我走到靠水的鱼摊旁，替她留意着海面潮线，顺口打听最近礁盘和渡船的消息。' });
    list.push({ label: '问卖饼阿婆', text: '我顺着鱼市东头找卖麦饼的阿婆买块饼，闲聊着问问镇上旧事。' });
  } else if (world.区域 === '灯塔岬') {
    list.push({ label: '察看哑掉的潮钟', text: '我绕到塔脚青铜潮钟底下，借着光细看空悬的钟纽和七年前留下的磕碰痕迹。' });
    list.push({ label: '查看值房门框', text: '我蹲在灯塔值房门口，凑近查看门框内侧墙灰上那串被人划掉的名字。' });
  } else if (world.区域 === '守潮会') {
    list.push({ label: '向季问渠讨教', text: '我敲了敲守潮会后间的门框，请教季书记潮表记录与失名名录上的旧账。' });
    list.push({ label: '核对回潮物', text: '我把随身带着的物件摊在账桌上，请季书记帮着照册子核对来历。' });
  } else if (world.区域 === '沉钟礁') {
    if (world.潮位 <= REEF_TIDE) {
      list.push({ label: '下礁缝赶海', text: '我弯腰在刚露出来的黑礁缝隙里摸索赶海，留神脚下青苔并寻找回潮物。' });
    }
    list.push({ label: '辨认远岸灯火', text: '我站稳礁石抬头望向北边灯塔的亮光，竖起耳朵分辨潮声里有没有异样。' });
  }

  if (world.阶段 === '异变期' && !hero.提灯.点亮 && hero.提灯.油量 > 0) {
    list.push({ label: '护火观察雾线', text: '雾色压得太低，我先把提灯点稳举到身前，试着辨认雾气流动的方向。' });
  }
  return list.slice(0, 3);
});

function submit() {
  game.sendAction(game.draft);
}

const scroller = ref<HTMLElement | null>(null);
watch(
  () => [game.floors.length, game.streaming, game.latestTools.length],
  () => {
    nextTick(() => {
      if (scroller.value) {
        scroller.value.scrollTop = scroller.value.scrollHeight;
      }
    });
  },
);
</script>
