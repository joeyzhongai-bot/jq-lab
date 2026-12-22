// Local import only. No web upload endpoint and no directory scans.
import { execFileSync } from 'node:child_process';
import { existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, rmdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';

const [source, title, summary = '', slug = 'film-' + randomUUID().slice(0, 8)] = process.argv.slice(2);
if (!source || !title?.trim() || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(slug)) {
  console.error('用法 npm run add:video -- "公开成片.mp4" "视频标题" "简介" "video-slug"');
  process.exit(1);
}
const src = resolve(source);
if (!/\.(mov|mp4|m4v)$/i.test(src) || !statSync(src).isFile()) throw Error('请选择一个本地 MP4、MOV 或 M4V 文件。');
const targets = ['public/videos/' + slug + '.mp4', 'public/posters/' + slug + '.jpg', 'src/content/videos/' + slug + '.md'];
if (targets.some(file => existsSync(file))) throw Error('同名视频或文章已存在，请换一个 slug。');
for (const dir of ['.astro', 'public/videos', 'public/posters', 'src/content/videos']) mkdirSync(dir, { recursive: true });
const work = mkdtempSync(join('.astro', 'import-'));
const run = (...args) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-nostdin', '-n', ...args], { stdio: 'inherit' });
try {
  const video = join(work, 'video.mp4'), image = join(work, 'poster.jpg'), page = join(work, 'index.md');
  run('-protocol_whitelist', 'file,pipe', '-f', 'mov', '-i', src, '-map', '0:v:0', '-map', '0:a:0?',
    '-map_metadata', '-1', '-map_chapters', '-1', '-vf', "scale=w='min(1920,iw)':h='min(1920,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2:flags=lanczos,setsar=1",
    '-c:v', 'libx264', '-crf', '21', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', video);
  const data = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-of', 'json',
    '-show_entries', 'stream=width,height:format=duration', video], { encoding: 'utf8' }));
  const { width, height } = data.streams[0];
  const seconds = Math.max(1, Math.round(Number(data.format.duration)));
  if (!Number.isFinite(seconds)) throw Error('无法获取视频时长。');
  run('-ss', String(Math.min(2, Number(data.format.duration) * 0.1)), '-i', video, '-frames:v', '1', '-q:v', '3', image);
  const date = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format(new Date());
  const duration = [Math.floor(seconds / 60), seconds % 60].map(n => String(n).padStart(2, '0')).join(':');
  const frontmatter = {
    title: title.trim(), summary: summary.trim(), publishedAt: date, duration,
    aspect: height > width ? '9:16' : '16:9', videoType: 'mp4',
    src: '/videos/' + slug + '.mp4', poster: '/posters/' + slug + '.jpg',
  };
  writeFileSync(page, '---\n' + Object.entries(frontmatter).map(([key, value]) => key + ': ' + JSON.stringify(value)).join('\n') + '\n---\n', 'utf8');
  // Publish the index last. Hard links cannot overwrite an existing destination.
  const placed = [];
  try {
    [video, image, page].forEach((file, i) => { linkSync(file, targets[i]); placed.push(targets[i]); });
  } catch (error) {
    placed.forEach(file => unlinkSync(file));
    throw error;
  }
  console.log('已导入 ' + targets[2] + '，本地路径 /videos/' + slug + '/。尚未部署。');
} finally {
  for (const name of readdirSync(work)) unlinkSync(join(work, name));
  rmdirSync(work);
}
