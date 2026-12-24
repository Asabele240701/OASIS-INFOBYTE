# Foldridge: guide for Claude Code

An open-island browser game (React, TanStack Start, three.js, TypeScript, Node 22+). Controls, features and a map of the code are in `README.md`, the plan is in `docs/GAME_PLAN.md`, and what changed is in `CHANGELOG.md`.

## Getting the latest version

Work happens on the branch `claude/file-review-p7nu67`. When asked to update or pull:

1. Run `git status`. If there are local changes, show them and ask before touching them.
2. Run `git fetch origin`, then `git switch claude/file-review-p7nu67`, then `git pull --ff-only`.
3. If the pull says the histories have diverged, the clone is probably from before 24 December 2026, when this branch's history was rewritten once to remove `node_modules`. Check `git log origin/claude/file-review-p7nu67..HEAD` for work that exists only here. Keep the old state with `git branch old-foldridge`, then ask before running `git reset --hard origin/claude/file-review-p7nu67`.
4. In `foldridge/`, run `npm install`, then `npm run dev`, and open http://localhost:8080.

Then summarise the new entries in `CHANGELOG.md`.

## Checks before committing

```sh
node --experimental-strip-types --test src/game/*.test.ts
npx tsc --noEmit
npx eslint src/game
npx prettier --check src/game
node scripts/with-app-env.mjs npx vite build
```

`npm test` stops early on eight template tests in `scripts/` that are unrelated to the game.

## Rules

- Target machine: 8 GB RAM, i5, integrated graphics, Ubuntu 24.04, full HD. Keep the game under 1 GB of memory.
- Models and textures are generated in code; add no downloads.
- The world, characters and names are original. Don't copy another game's.
- Never commit `node_modules`.
- The notebooks in the folder above are a separate project; leave them alone.
- Add a `CHANGELOG.md` entry with every update.
