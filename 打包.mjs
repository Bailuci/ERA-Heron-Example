// 一键打包《蜃湾异闻》(ERA-Heron示例卡): era-init → webpack 构建两个脚本 → 内联脚本与状态栏 → tavern_sync bundle.
// 本卡不托管到 GitHub, 扩展脚本、同层界面和状态栏都内联进角色卡.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = import.meta.dirname;
const card = path.join(root, 'src', 'ERA-Heron示例卡');
const run = command => execSync(command, { cwd: root, stdio: 'inherit', env: { ...process.env, CI: 'true' } });

run('pnpm era-init ERA-Heron示例卡');

// 状态栏写进正则的“替换为”: 其中的 $数字、$<名字> 会被当成正则分组, {{ }} 会被当成宏,
// \{ \} 与 <user> 之类会被酒馆宏引擎改写, 打包前先拦下
fs.mkdirSync(path.join(card, '构建'), { recursive: true });
const html = fs.readFileSync(path.join(card, '界面', '状态栏.html'), 'utf8').replaceAll('\r\n', '\n');
const rewritten = html.match(/\$\d|\$<|\{\{|\\\{|\\\}|<(user|bot|char|group|charifnotgroup)>|```/i);
if (rewritten) {
  throw new Error(`状态栏.html 含有会被酒馆正则或宏改写的内容: ${rewritten[0]}`);
}
fs.writeFileSync(path.join(card, '界面', '状态栏.regex.txt'), '```html\n' + html.trimEnd() + '\n```');

run('pnpm exec webpack --mode production');

// 脚本内容不经过正则和宏处理, 直接内联; 只需保证没有字面量 </script
for (const [source, target] of [
  ['脚本/扩展/index.js', '扩展.js'],
  ['脚本/同层前端/index.js', '同层前端.js'],
]) {
  const built = path.join(root, 'dist', 'ERA-Heron示例卡', source);
  const script = fs.readFileSync(built, 'utf8').replace(/\n?\/\/# sourceMappingURL=.*$/m, '');
  if (/<\/script/i.test(script)) {
    throw new Error(`${source} 含有 </script, 内联后会截断脚本`);
  }
  fs.writeFileSync(path.join(card, '构建', target), script);
  console.log(`内联 ${source}: ${(script.length / 1024).toFixed(1)} KB`);
}

run('node tavern_sync.mjs bundle ERA-Heron示例卡');
