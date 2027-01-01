import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const DIR = path.join(ROOT, '7sdb8hns7');
const OUT = path.join(DIR, 'story-manifest.js');

const files = {};
for (let i = 1; i <= 10; i++) {
  const name = i + '.txt';
  const full = path.join(DIR, name);
  if (fs.existsSync(full)) {
    files[name] = fs.readFileSync(full, 'utf8');
  }
}

fs.writeFileSync(
  OUT,
  '/* 自动生成，运行 node tool/build-story.mjs 更新 */\n'
  + 'window.STORY_DATA = ' + JSON.stringify({ files }, null, 2) + ';\n',
  'utf8'
);

console.log('[story] 已打包', Object.keys(files).length, '个 txt ->', path.relative(ROOT, OUT));