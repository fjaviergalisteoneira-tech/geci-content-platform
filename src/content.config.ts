import { defineCollection, z } from 'astro:content';
import { glob } from 'astro/loaders';

// The `blog` collection is the publish surface. Each post is a markdown file in
// src/content/blog/. Adding a file + `git push` (or `npm run deploy`) publishes it.
const blog = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/blog' }),
  schema: z.object({
    title: z.string(),
    description: z.string(),
    pubDate: z.coerce.date(),
    draft: z.boolean().default(false),
  }),
});

export const collections = { blog };
