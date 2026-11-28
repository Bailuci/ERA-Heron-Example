<template>
  <div v-if="data" class="panel">
    <h3>
      行囊
      <small class="muted">· 随身铜钱 {{ data.主角.铜钱 }} 文</small>
    </h3>

    <ul v-if="items.length" class="items">
      <li v-for="[name, item] in items" :key="name">
        <div class="row-between">
          <div class="item-info">
            <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap">
              <strong>{{ CATEGORY_ICON[item.类别] ?? '📦' }} {{ name }} ×{{ item.数量 }}</strong>
              <span class="tag" :class="{ accent: item.类别 === '信物' }">{{ item.类别 }}</span>
            </div>
            <small class="muted">{{ item.备注 || '没有特别记号' }}</small>
          </div>
          <div class="item-actions">
            <button v-if="ITEM_EFFECTS[name]" type="button" class="chip" :disabled="game.busy" @click="game.useItem(name)">
              {{ ITEM_EFFECTS[name].label }}
            </button>
            <button
              v-if="data.世界.区域 === '守潮会' && SELL_PRICES[name]"
              type="button"
              class="chip accent"
              :disabled="game.busy"
              @click="game.sellItem(name)"
            >
              交收 +{{ SELL_PRICES[name] }} 文
            </button>
            <button
              type="button"
              class="chip ghost"
              :disabled="game.busy"
              :title="item.类别 === '信物' ? '信物受 $meta.necessary 保护，点击可演示被结构拒绝' : '丢弃这件物品'"
              @click="game.dropItem(name)"
            >
              {{ item.类别 === '信物' ? '试丢(受保护)' : '丢弃' }}
            </button>
          </div>
        </div>
      </li>
    </ul>
    <p v-else class="muted">行囊空空如也。</p>

    <template v-if="data.世界.区域 === '鱼市'">
      <h4>苏阿满的摊子</h4>
      <p class="muted" style="font-size: 12px; margin-bottom: 8px">
        价钱由变量 <code>公式.讨价</code> 按交情折算 (当前好感 {{ data.人物.苏阿满?.好感 ?? 0 }})。
        购买走原子提交 (<code>atomic: true</code>)，铜钱不足时整笔拒绝。
      </p>
      <ul class="items">
        <li v-for="goods in SHOP_ITEMS" :key="goods.name">
          <div class="row-between">
            <div class="item-info">
              <strong>{{ goods.name }}</strong>
              <small class="muted">{{ goods.note }}</small>
            </div>
            <div class="item-actions">
              <span v-if="(game.quotes[goods.name] ?? goods.price) < goods.price" class="muted strike">{{ goods.price }} 文</span>
              <button
                type="button"
                class="chip"
                :class="{ accent: data.主角.铜钱 >= (game.quotes[goods.name] ?? goods.price) }"
                :disabled="game.busy"
                @click="game.buy(goods.name)"
              >
                {{ game.quotes[goods.name] ?? goods.price }} 文买下
              </button>
            </div>
          </div>
        </li>
      </ul>
    </template>
    <p v-else class="muted" style="margin-top: 10px; font-size: 12.5px">
      提示：去「鱼市」可向苏阿满购置油药；去「守潮会」可按册价交收回潮物换铜钱。
    </p>
  </div>
</template>

<script setup lang="ts">
import { ITEM_EFFECTS, SELL_PRICES, SHOP_ITEMS } from '../../../共享/规则';
import { useEraStore, useGameStore } from '../store';

const CATEGORY_ICON: Record<string, string> = {
  信物: '🔏',
  消耗品: '🧪',
  回潮物: '🐚',
  工具: '🧭',
  杂物: '🪢',
};

const game = useGameStore();
const { data } = storeToRefs(useEraStore());
const items = computed(() => Object.entries(data.value?.背包 ?? {}).filter(([, item]) => item.数量 > 0));
</script>
