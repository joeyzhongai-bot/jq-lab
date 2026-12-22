import { defineCollection, z } from 'astro:content';
import { glob } from 'astro/loaders';

const readingFields = {
  updatedAt: z.coerce.date().optional(),
  agentQuote: z.string().trim().min(10).max(220).optional(),
};

const essays = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/essays' }),
  schema: z.object({
    title: z.string(),
    summary: z.string(),
    publishedAt: z.coerce.date(),
    ...readingFields,
    topic: z.string(),
    archiveOnly: z.boolean().default(false),
    featured: z.boolean().default(false),
    cover: z.string().optional(),
    readingMinutes: z.number().int().positive().optional(),
    draft: z.boolean().default(false),
  }),
});

const notes = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/notes' }),
  schema: z.object({
    title: z.string(),
    summary: z.string(),
    publishedAt: z.coerce.date(),
    ...readingFields,
    topic: z.string(),
    archiveOnly: z.boolean().default(false),
    draft: z.boolean().default(false),
  }),
});

const videos = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/videos' }),
  schema: z.object({
    title: z.string(),
    summary: z.string(),
    publishedAt: z.coerce.date(),
    ...readingFields,
    duration: z.string(),
    aspect: z.enum(['16:9', '9:16']).default('16:9'),
    demo: z.boolean().default(false),
    videoType: z.enum(['mp4', 'bilibili', 'external']),
    src: z.string().optional(),
    bvid: z.string().optional(),
    externalUrl: z.string().optional(),
    platformLabel: z.string().optional(),
    poster: z.string(),
    featured: z.boolean().default(false),
    draft: z.boolean().default(false),
  }),
});

const lab = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/lab' }),
  schema: z.object({
    title: z.string(),
    summary: z.string(),
    publishedAt: z.coerce.date(),
    kind: z.string(),
    embedUrl: z.string().optional(),
    externalUrl: z.string().optional(),
    status: z.string().optional(),
    featured: z.boolean().default(false),
    aspect: z.enum(['16:9', '4:3', 'tall']).default('16:9'),
    draft: z.boolean().default(false),
  }),
});

export const collections = { essays, notes, videos, lab };
