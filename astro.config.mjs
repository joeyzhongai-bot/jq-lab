import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import { cp, readdir, readFile, writeFile } from 'node:fs/promises';
import { brandName, brandedText } from './src/utils/brand.mjs';
import sirv from 'sirv';

const rawBase = (process.env.PUBLIC_BASE_PATH || '').trim();
const base = rawBase && rawBase !== '/' ? '/' + rawBase.replace(/^\/+|\/+$/gu, '') : undefined;

const staticPrefixes = new Set([
  'posters', 'fonts', 'videos', 'experiments', 'skills',
  'essays', 'notes', 'lab', 'meet', 'insights', 'about',
  'questions', 'discover', 'network', 'rules', 'community',
  'connect', 'talk', 'me', 'desk', 'room', 'stories',
  'favicon.svg', 'apple-touch-icon.png', 'rss.xml',
  'agent.md', 'network.md', 'llms.txt', 'search-index.json',
  '_pdf', '_licenses',
]);

async function rewriteSubpath(dir, prefix) {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const target = new URL(entry.name + (entry.isDirectory() ? '/' : ''), dir);
    if (entry.isDirectory()) {
      await rewriteSubpath(target, prefix);
      continue;
    }
    if (entry.name.endsWith('.html')) {
      const html = await readFile(target, 'utf8');
      const next = html
        .replace(/\b(href|src|srcset)=(["'])\/(?!\/)([^"']*)\2/gu, (match, attr, quote, rest) => {
          if (!rest) return `${attr}=${quote}${prefix}/${quote}`;
          const head = rest.split(/[/?#]/u, 1)[0];
          if ('/' + rest === prefix || ('/' + rest).startsWith(prefix + '/')) return match;
          if (!staticPrefixes.has(head)) return match;
          return `${attr}=${quote}${prefix}/${rest}${quote}`;
        })
        .replace(/url\((['"]?)\/(fonts|posters|videos)\//gu, `url($1${prefix}/$2/`);
      if (next !== html) await writeFile(target, next);
    } else if (entry.name.endsWith('.css')) {
      const css = await readFile(target, 'utf8');
      const next = css.replace(/url\((['"]?)\/(fonts|posters|videos)\//gu, `url($1${prefix}/$2/`);
      if (next !== css) await writeFile(target, next);
    }
  }
}

export default defineConfig({
  output: 'static',
  base,
  // Lazy browser-only file readers ship native ESM and do not need dev prebundling.
  vite: { esbuild: { jsx: 'automatic', jsxImportSource: 'preact' }, optimizeDeps: { exclude: ['pdfjs-dist', 'fflate'] } },
  site: process.env.PUBLIC_SITE_URL || 'https://community.invalid',
  integrations: [
    sitemap({
      filter: (url) => {
        const pathname = new URL(url).pathname;
        const localPath = base && pathname.startsWith(base + '/') ? pathname.slice(base.length) : pathname;
        return !/^\/(me|desk|room|stories|talk)(\/|$)/u.test(localPath);
      },
    }),
    {
      name: 'joey-talk',
      hooks: {
        'astro:build:done': async ({ dir }) => {
          const reading=JSON.parse(await readFile(new URL('reading.json',dir),'utf8'));
          for (const item of reading) {
            if (!item.quote) continue;
            const relPath = (base && item.path.startsWith(base + '/') ? item.path.slice(base.length) : item.path).replace(/^\/+/u, '');
            const page=await readFile(new URL(relPath+'index.html',dir),'utf8');
            const literal=item.quote.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
            if (!page.includes(literal)) throw Error(item.path+' 的 agentQuote 在公开页面里找不到。请重新从正文复制。');
          }
          for(const name of ['network.md','agent.md','llms.txt','skills/jinqiu-lab-reader/SKILL.md']){
            await writeFile(new URL(name,dir),brandedText(await readFile('public/'+name,'utf8')));
          }
          const title=brandName.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
          const field=new URL('experiments/signal-field/index.html',dir);
          await writeFile(field,(await readFile(field,'utf8')).replace('锦秋Lab</title>',()=>title+'</title>'));
          await cp('node_modules/pdfjs-dist/cmaps', new URL('_pdf/cmaps/', dir), { recursive: true });
          await cp('node_modules/pdfjs-dist/LICENSE', new URL('_pdf/LICENSE', dir));
          for (const family of ['inter','source-serif-4']) {
            await cp('node_modules/@fontsource-variable/'+family+'/LICENSE', new URL('_licenses/'+family+'.txt',dir));
          }
          for (const name of ['fflate','preact']) {
            await cp('node_modules/'+name+'/LICENSE',new URL('_licenses/'+name+'.txt',dir));
          }
          if (base) {
            await rewriteSubpath(dir, base);
          }
        },
        'astro:server:setup': async ({ server }) => {
          const { createApp } = await import('./server/app.mjs');
          // Match the packaged reader without using an old dist/ catalog after a post becomes a draft.
          const reading=[];
          const api = createApp(undefined,{preview:true,reading});
          server.middlewares.use('/_pdf/cmaps', sirv('node_modules/pdfjs-dist/cmaps'));
          server.middlewares.use(async (req,_res,next)=>{
            if (!['/api/lab/briefing','/api/a2a'].includes(req.url?.split('?')[0])) return next();
            try {
              const page=await server.ssrLoadModule('/src/pages/reading.json.ts');
              const catalog=await (await page.GET()).json();
              reading.splice(0,reading.length,...catalog);
              next();
            } catch (error) { next(error); }
          });
          server.middlewares.use(api.handle);
          server.httpServer?.once('close', api.close);
        },
      },
    },
  ],
  markdown: {
    shikiConfig: {
      theme: 'github-dark',
      wrap: true,
    },
  },
});
