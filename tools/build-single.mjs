/**
 * 把 account-book 打包成一个单文件 HTML（样式与脚本全部内联），方便发到手机上离线使用。
 *
 *   node tools/build-single.mjs
 *
 * 产物：与 account-book 同级目录下的「记账本-单文件.html」
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, '..', '记账本-单文件.html');

let html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

// 1. 去掉只在 http(s) 部署时有意义的 PWA 片段
html = html.replace(/<!-- pwa:start[\s\S]*?<!-- pwa:end -->\s*/g, '');

// 2. 内联样式
html = html.replace('<link rel="stylesheet" href="css/style.css">', () => {
  const css = fs.readFileSync(path.join(root, 'css/style.css'), 'utf8');
  return '<style>\n' + css + '\n</style>';
});

// 3. 内联脚本（按页面里的顺序）
html = html.replace(/<script src="(js\/[^"]+)"><\/script>/g, (_match, file) => {
  const code = fs.readFileSync(path.join(root, file), 'utf8');
  return '<script>\n/* ' + file + ' */\n' + code + '\n</script>';
});

// 4. 顶部加一句说明
html = html.replace(
  '<!DOCTYPE html>',
  '<!DOCTYPE html>\n<!-- 记账本 单文件版：样式与脚本已全部内联，可离线打开。源码见 account-book/ 目录。 -->'
);

fs.writeFileSync(out, html);

const left = html.match(/src="js\/|href="css\/|manifest\.webmanifest|sw\.js/g) || [];
console.log('已生成', out, Buffer.byteLength(html), 'bytes');
console.log('残留外部引用：', left.length);
