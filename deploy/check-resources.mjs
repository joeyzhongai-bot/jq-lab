import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const banned = /fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com|cdn\.jsdelivr\.net|youtube\.com/i;
const root = process.argv[2] || 'dist';
// A build outside the checkout can inherit Astro's cache and old preview files.
// Accept routes, assets explicitly put in public/, and known generated outputs.
const allowed = new Set([
  ...readdirSync('public'),
  ...readdirSync('src/pages').map(name=>name.replace(/\.(astro|js|ts)$/,'').replace(/^(index|404)$/,'$1.html')),
  '_astro','_licenses','_pdf','sitemap-index.xml','sitemap-0.xml'
]);
for(const name of readdirSync(root)) {
  if(!allowed.has(name)) throw Error('构建目录混入未声明的文件或目录，请重新构建并检查来源。'+name);
}

function check(directory) {
  for (const file of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, file.name);
    if (file.isDirectory()) {
      check(path);
      continue;
    }
    if (!file.isFile() || /\.(mp4|webm|mov|mp3|m4a|woff2?|jpe?g|png|webp|avif)$/i.test(file.name)) continue;
    const content = readFileSync(path, 'utf8');
    if (!banned.test(content)) continue;
    // A bare domain printed as inline code in an article is not a resource.
    // Keep scanning the entire line, including URLs, attributes, CSS and scripts.
    const source = /\.html?$/i.test(path) ? content.replace(/<code>[\w.-]+<\/code>/gi, '') : content;
    const match = source.match(banned);
    if (match) {
      console.error(`${relative(root, path)} 引用了 ${match[0]}`);
      process.exitCode = 1;
    }
  }
}
check(root);
