<template>
  <div v-if="data" class="panel">
    <h3>账簿与差事</h3>
    <ul class="quests">
      <li v-for="[name, quest] in quests" :key="name" :class="`q-${quest.状态}`">
        <div class="row-between">
          <div class="item-info">
            <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap">
              <strong>{{ name }}</strong>
              <span class="tag" :class="quest.状态 === '可领取' ? 'accent' : ''">{{ quest.状态 }}</span>
            </div>
            <small class="soft">{{ quest.简述 }}</small>
          </div>
          <div class="item-actions">
            <button v-if="quest.状态 === '未接'" type="button" class="chip" :disabled="game.busy" @click="game.startQuest(name)">
              接下
            </button>
            <button v-if="quest.状态 === '可领取'" type="button" class="chip accent" :disabled="game.busy" @click="game.claimReward(name)">
              领赏 (+{{ quest.酬劳 }} 文)
            </button>
            <button
              v-if="quest.状态 === '已完成' && game.canReplayClaim(name)"
              type="button"
              class="chip ghost"
              :disabled="game.busy"
              title="用同一个幂等键再提交一次，会返回 skipped"
              @click="game.replayClaim(name)"
            >
              重复提交 (演示幂等键)
            </button>
          </div>
        </div>

        <div class="meter" style="margin-bottom: 0">
          <div class="meter-head">
            <small class="muted">
              进度 {{ quest.进度 }} / {{ quest.目标 }} · 酬劳 {{ quest.酬劳 }} 文
              <template v-if="QUEST_CLAIM_AT[name]"> · 回{{ QUEST_CLAIM_AT[name] }}领赏</template>
            </small>
          </div>
          <div class="bar">
            <div class="fill xp" :style="{ width: `${Math.min(100, Math.round((quest.进度 / Math.max(1, quest.目标)) * 100))}%` }"></div>
          </div>
        </div>
      </li>
    </ul>
  </div>
</template>

<script setup lang="ts">
import { QUEST_CLAIM_AT, useEraStore, useGameStore } from '../store';

const game = useGameStore();
const { data } = storeToRefs(useEraStore());
const ORDER: Record<string, number> = { 可领取: 0, 进行中: 1, 未接: 2, 已完成: 3 };
const quests = computed(() => Object.entries(data.value?.任务 ?? {}).sort((a, b) => ORDER[a[1].状态] - ORDER[b[1].状态]));
</script>
