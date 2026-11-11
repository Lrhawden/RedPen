# Test-Marking

AI marking for GCSE science: scan a class set of papers and get them back marked, with feedback under every question.

## How it is put together

- **App:** TanStack Start (React, TypeScript, Tailwind), built with Vite.
- **Data, files and sign-in:** Supabase.
- **AI reading and marking:** Anthropic's API (Claude). Each AI job has its own model setting in `src/lib/ai/profiles.ts`.
- **Hosting:** Netlify. See `netlify.toml`.

`AGENTS.md` describes the architecture in more detail.

## Run it locally

You need [Bun](https://bun.sh) (or Node.js 22 with npm).

```sh
bun install
cp .env.example .env   # then fill in the values
bun run dev
```

Other commands: `bun run test` (unit tests), `bun run build` (production build), `bun run lint`.

## Set up a fresh Supabase project

Paste the whole of `supabase/setup.sql` into the Supabase SQL Editor and run it once. It creates the tables, access rules and storage buckets, and limits sign-up to the administrator emails listed at the end of the file.

Then, under Authentication > URL Configuration, set the Site URL to the address the app is hosted at.

## Deploy

Netlify builds and deploys from this repository using `netlify.toml`. The secrets it needs are listed in `.env.example`; add them under Project configuration > Environment variables in Netlify. They are never stored in this repository.
