<template>
  <div class="panel">
    <h3>ERA 工坊与自检</h3>
    <p class="muted" style="font-size: 12.5px; margin-bottom: 10px">
      面向作者拆卡的实验室：只做读取、状态诊断与指令试算，不会改写当前聊天变量。
    </p>
    <button type="button" class="chip accent" :disabled="running" @click="run">{{ running ? '检查中…' : '运行全套自检' }}</button>

    <template v-if="report">
      <h4>ERA 版本与 2.0.4 特性</h4>
      <div class="card">
        <p>
          <strong>ERA-Heron {{ report.version }}</strong> ·
          <span :class="report.versionOk ? 'good' : 'bad'">requireEra('2.0.4'): {{ report.versionOk ? '通过' : '未通过' }}</span>
        </p>
        <p class="muted" style="font-size: 12px">
          分步更新: {{ report.extraSettings.extra ? '开启' : '关闭' }} · 正文前规划: {{ report.extraSettings.plan ? '开启' : '关闭' }}
        </p>
        <p v-if="report.missing.length" class="bad">缺少特性: {{ report.missing.join('、') }}</p>
      </div>

      <h4>脚本注册状态</h4>
      <ul class="checks card">
        <li v-for="(ok, name) in report.registrations" :key="name" :class="ok ? 'good' : 'bad'">
          {{ ok ? '✓' : '✗' }} {{ name }}
        </li>
      </ul>

      <h4>Era.checkSchema() 结构诊断</h4>
      <div class="card">
        <p :class="report.schema.valid ? 'good' : 'bad'">
          {{ report.schema.registered ? (report.schema.valid ? '✓ 当前变量完全符合 Zod 结构' : `${report.schema.issues.length} 处不符合`) : '没有注册结构' }}
        </p>
        <ul v-if="report.schema.issues.length" class="checks">
          <li v-for="issue in report.schema.issues" :key="issue.path" class="bad">{{ issue.path }}: {{ issue.message }}</li>
        </ul>
      </div>

      <h4>Era.simulate() 越界防护试算</h4>
      <div class="card">
        <p class="muted" style="font-size: 12px; margin-bottom: 6px">
          试算“花掉 999999 文、篡改只读公式、删除必要背包”，应全部被结构与 $meta 拦截：
        </p>
        <ul class="checks">
          <li v-for="problem in report.trialProblems" :key="problem" class="good">{{ problem }}</li>
          <li v-if="report.trialProblems.length === 0" class="bad">没有任何一项被拦下</li>
        </ul>
      </div>

      <h4>当前动态世界书条目实时预览</h4>
      <div class="card">
        <p class="muted" style="font-size: 12px; margin-bottom: 6px">
          由 <code>decideDynamicEntry</code> 内存过滤选出（世界书原开关始终为关）：
        </p>
        <ul class="checks">
          <li v-for="name in report.liveDynamic.names" :key="name" class="good">✓ {{ name }}</li>
        </ul>
        <pre v-if="report.liveDynamic.content" class="preview" style="margin-top: 8px">{{ report.liveDynamic.content }}</pre>
      </div>

      <h4>上次 generate() 注入条目</h4>
      <div class="card">
        <ul class="checks">
          <li v-for="name in report.injected" :key="name">{{ name }}</li>
          <li v-if="report.injected.length === 0" class="muted">本次打开界面后尚未发起生成</li>
        </ul>
      </div>
    </template>

    <h4>核心模式速查</h4>
    <div class="card formula-list">
      <div class="formula-item"><strong>全屏层级隔离：</strong>覆盖层 <code>z-index: 20000</code> &lt; ERA 面板 <code>30000</code>，全屏时仍可打开 ERA 工作台。</div>
      <div class="formula-item"><strong>防重入与原子写入：</strong>界面操作走 <code>Era.commit(..., { atomic: true, key })</code>，<code>origin === 'api'</code> 免受单回合涨幅限幅误伤。</div>
      <div class="formula-item"><strong>确定性重算：</strong>钩子与工具统一使用 <code>ctx.random()</code> 和 <code>ctx.math</code>，删楼与切换后经 <code>Era.sync('auto')</code> 一致重算。</div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { useGameStore } from '../store';

const game = useGameStore();
const report = ref<Awaited<ReturnType<typeof game.selfCheck>> | null>(null);
const running = ref(false);

async function run() {
  running.value = true;
  try {
    report.value = await game.selfCheck();
  } catch (e) {
    game.notify('error', `自检失败: ${(e as { message?: unknown })?.message ?? e}`);
  } finally {
    running.value = false;
  }
}

onMounted(() => {
  run();
});
</script>
