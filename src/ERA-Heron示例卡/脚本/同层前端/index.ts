/**
 * 同层前端的挂载入口 (卡片脚本).
 *
 * 视口架构:
 * - 酒馆助手脚本运行在隐藏的 script iframe 中，因此必须通过 hostDoc (window.parent.document)
 *   将 #xinwan-layer 挂载到宿主 SillyTavern 的 document.body 下。
 * - #xinwan-layer 始终挂在 hostDoc.body 下，切换「全屏沉浸 / 嵌入聊天 / 收起」时只改样式，
 *   绝不移动 DOM 父节点，避免 iframe 重载导致 Vue/Pinia 实例销毁。
 * - 全屏模式使用 z-index: 20000，低于 ERA-Heron 悬浮球与面板 (z-index: 30000)，
 *   确保在全屏沉浸模式下仍可随时点开 ERA 面板查看变量、日志与诊断。
 * - 支持浏览器原生 Fullscreen API (对 hostDoc.documentElement 请求全屏，ERA 面板同样可见) 与 Esc 退出。
 */
import { teleportStyle } from '@util/script';
import App from './ui/App.vue';
import './ui/styles.css';

export type ViewMode = 'fullscreen' | 'embedded' | 'collapsed';

const MODE_KEY = 'xinwan:ui-mode';
const LAST_OPEN_KEY = 'xinwan:ui-last-open';
const LEGACY_COLLAPSED_KEY = 'xinwan:ui-collapsed';

function getHostWindow(): Window {
  try {
    if (window.parent && window.parent !== window && window.parent.document) {
      return window.parent;
    }
  } catch {
    // 跨域等异常回退当前窗口
  }
  return window;
}

function readInitialMode(): { mode: ViewMode; lastOpen: 'fullscreen' | 'embedded' } {
  try {
    const saved = localStorage.getItem(MODE_KEY);
    const last = localStorage.getItem(LAST_OPEN_KEY) === 'embedded' ? 'embedded' : 'fullscreen';
    if (saved === 'fullscreen' || saved === 'embedded' || saved === 'collapsed') {
      return { mode: saved, lastOpen: saved === 'collapsed' ? last : saved };
    }
    if (localStorage.getItem(LEGACY_COLLAPSED_KEY) === '1') {
      return { mode: 'collapsed', lastOpen: 'fullscreen' };
    }
  } catch {
    // 隐私模式等忽略
  }
  return { mode: 'fullscreen', lastOpen: 'fullscreen' };
}

function writeMode(mode: ViewMode, lastOpen: 'fullscreen' | 'embedded') {
  try {
    localStorage.setItem(MODE_KEY, mode);
    localStorage.setItem(LAST_OPEN_KEY, lastOpen);
  } catch {
    // 忽略存储受限
  }
}

async function mount() {
  const hostWin = getHostWindow();
  const hostDoc = hostWin.document;
  const script_id = getScriptId();
  $(hostDoc).find(`[data-xinwan="${script_id}"]`).remove();

  const initial = readInitialMode();
  const shellState = reactive({
    viewMode: initial.mode as ViewMode,
    lastOpen: initial.lastOpen as 'fullscreen' | 'embedded',
    nativeFullscreen: Boolean(hostDoc.fullscreenElement),
  });

  const $layer = $('<div>')
    .attr({ script_id, 'data-xinwan': script_id, id: 'xinwan-layer' })
    .css({
      position: 'fixed',
      display: 'none',
      overflow: 'hidden',
      background: '#0b131c',
      boxShadow: 'none',
    })
    .appendTo(hostDoc.body);

  const $reopen = $('<button type="button">')
    .attr({ script_id, 'data-xinwan': script_id, id: 'xinwan-reopen', title: '展开《蜃湾异闻》同层界面' })
    .text('🏮 蜃湾界面')
    .css({
      position: 'fixed',
      top: '12px',
      right: '56px',
      zIndex: 36,
      padding: '7px 14px',
      borderRadius: '999px',
      border: '1px solid rgba(232, 176, 75, 0.72)',
      background: 'rgba(17, 29, 41, 0.94)',
      color: '#f5d99d',
      fontSize: '13px',
      fontWeight: '600',
      letterSpacing: '0.04em',
      boxShadow: '0 6px 18px rgba(0, 0, 0, 0.42)',
      backdropFilter: 'blur(8px)',
      cursor: 'pointer',
      display: 'none',
    })
    .appendTo(hostDoc.body);

  let rafId = 0;
  const syncEmbeddedRect = () => {
    if (shellState.viewMode !== 'embedded') {
      return;
    }
    const sheld = hostDoc.getElementById('sheld');
    if (!sheld) {
      $layer.css({
        top: '0',
        left: '0',
        width: '100vw',
        height: '100dvh',
        zIndex: 35,
        borderRadius: '0',
      });
      return;
    }
    const rect = sheld.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      return;
    }
    $layer.css({
      top: `${Math.round(rect.top)}px`,
      left: `${Math.round(rect.left)}px`,
      width: `${Math.round(rect.width)}px`,
      height: `${Math.round(rect.height)}px`,
      right: 'auto',
      bottom: 'auto',
      zIndex: 35,
      borderRadius: '8px',
      boxShadow: '0 0 0 1px rgba(42, 64, 84, 0.75)',
    });
  };

  const syncReopenRect = () => {
    if (shellState.viewMode !== 'collapsed') {
      return;
    }
    const sheld = hostDoc.getElementById('sheld');
    if (sheld) {
      const rect = sheld.getBoundingClientRect();
      if (rect.width > 120 && rect.height > 80) {
        $reopen.css({
          top: `${Math.max(8, Math.round(rect.top + 8))}px`,
          right: `${Math.max(12, Math.round(hostWin.innerWidth - rect.right + 12))}px`,
        });
        return;
      }
    }
    $reopen.css({ top: '12px', right: '56px' });
  };

  const scheduleSync = () => {
    if (rafId) {
      hostWin.cancelAnimationFrame(rafId);
    }
    rafId = hostWin.requestAnimationFrame(() => {
      rafId = 0;
      syncEmbeddedRect();
      syncReopenRect();
    });
  };

  const applyViewMode = (mode: ViewMode) => {
    if (mode !== 'collapsed') {
      shellState.lastOpen = mode;
    }
    shellState.viewMode = mode;
    writeMode(mode, shellState.lastOpen);

    if (mode === 'collapsed') {
      $layer.css('display', 'none');
      $reopen.css('display', 'inline-flex');
      syncReopenRect();
      return;
    }

    $reopen.css('display', 'none');
    $layer.css('display', 'block');

    if (mode === 'fullscreen') {
      // z-index 20000: 覆盖酒馆界面，但低于 ERA 悬浮球与面板 (z-index: 30000)
      $layer.css({
        top: '0',
        left: '0',
        right: '0',
        bottom: '0',
        width: '100vw',
        height: '100dvh',
        zIndex: 20000,
        borderRadius: '0',
        boxShadow: 'none',
      });
    } else {
      syncEmbeddedRect();
    }
  };

  const toggleNativeFullscreen = async () => {
    try {
      if (hostDoc.fullscreenElement) {
        await hostDoc.exitFullscreen();
      } else {
        if (shellState.viewMode !== 'fullscreen') {
          applyViewMode('fullscreen');
        }
        await hostDoc.documentElement.requestFullscreen();
      }
    } catch (error) {
      console.warn('[蜃湾界面] 原生全屏切换受限', error);
    }
  };

  $reopen.on('click', () => applyViewMode(shellState.lastOpen));

  const $frame = $('<iframe>')
    .attr({
      script_id,
      title: '蜃湾异闻',
      srcdoc:
        '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body></body></html>',
    })
    .css({ width: '100%', height: '100%', border: '0', display: 'block', background: '#0b131c' });
  const loaded = new Promise<void>(resolve => $frame.one('load', () => resolve()));
  $frame.appendTo($layer);
  await loaded;

  const frame_document = ($frame[0] as HTMLIFrameElement).contentDocument!;
  const root = frame_document.createElement('div');
  root.id = 'xinwan-root';
  frame_document.body.appendChild(root);

  const onEscape = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || event.isComposing) {
      return;
    }
    if (hostDoc.fullscreenElement) {
      hostDoc.exitFullscreen().catch(() => {});
      return;
    }
    // ERA 面板或酒馆对话框打开时优先让它们响应 Esc
    if (hostDoc.querySelector('dialog[open], .era-root .era-panel, .era-panel')) {
      return;
    }
    if (shellState.viewMode === 'fullscreen') {
      applyViewMode('embedded');
    }
  };

  const onFullscreenChange = () => {
    shellState.nativeFullscreen = Boolean(hostDoc.fullscreenElement);
    scheduleSync();
  };

  const sheldEl = hostDoc.getElementById('sheld');
  const Observer = (hostWin as unknown as { ResizeObserver?: typeof ResizeObserver }).ResizeObserver ?? ResizeObserver;
  const observer = typeof Observer !== 'undefined' && sheldEl ? new Observer(scheduleSync) : null;
  if (observer && sheldEl) {
    observer.observe(sheldEl);
  }
  hostWin.addEventListener('resize', scheduleSync);
  hostDoc.addEventListener('keydown', onEscape);
  hostDoc.addEventListener('fullscreenchange', onFullscreenChange);
  frame_document.addEventListener('keydown', onEscape);

  const app = createApp(App, {
    shellState,
    onSetViewMode: applyViewMode,
    onToggleNativeFullscreen: toggleNativeFullscreen,
  }).use(createPinia());
  app.mount(root);
  // 单文件组件的样式注入在脚本 iframe 里, 复制到界面 iframe
  teleportStyle(frame_document.head);
  applyViewMode(shellState.viewMode);

  $(window).on('pagehide', () => {
    if (rafId) {
      hostWin.cancelAnimationFrame(rafId);
    }
    observer?.disconnect();
    hostWin.removeEventListener('resize', scheduleSync);
    hostDoc.removeEventListener('keydown', onEscape);
    hostDoc.removeEventListener('fullscreenchange', onFullscreenChange);
    frame_document.removeEventListener('keydown', onEscape);
    app.unmount();
    $layer.remove();
    $reopen.remove();
  });
}

$(() => {
  errorCatched(mount)();
});
