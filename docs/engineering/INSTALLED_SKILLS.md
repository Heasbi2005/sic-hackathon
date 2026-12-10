# Installed engineering skills

Skill manifests are installed under `.agents/skills/` using the official Skills CLI (`npx --yes skills add <owner/repo> --skill <name> --copy --yes`). Repository discovery used the CLI's `--list` mode. Verification: `find .agents/skills -mindepth 2 -maxdepth 2 -name SKILL.md` returned 26 manifests, and `npx --yes skills list --json` listed each as project-scoped and tracked for Claude Code. Instructions below are available at each listed `SKILL.md`; relevant instruction files were read during this work. This is a local project installation, not a claim that other agents automatically load them.

## Repository audit and skills installed

| Source repository | Skills discovered (CLI listing) | Installed skill(s) | Method / location | Intended use |
|---|---|---|---|---|
| [vercel-labs/agent-skills](https://github.com/vercel-labs/agent-skills) | 9; includes `web-design-guidelines`, `vercel-react-best-practices`, `vercel-composition-patterns` | `web-design-guidelines`, `vercel-react-best-practices` | Skills CLI copy → `.agents/skills/` | UI guideline review and React performance patterns |
| [anthropics/skills](https://github.com/anthropics/skills) | 20; includes `frontend-design`, `webapp-testing`, `theme-factory` | `frontend-design`, `webapp-testing`, `theme-factory` | Skills CLI copy → `.agents/skills/` | Intentional product-specific visual design; browser test workflows; theme reference (only relevant for themed artifacts) |
| [emilkowalski/skills](https://github.com/emilkowalski/skills) | 22; includes animation/design engineering skills | `emil-design-eng`, `improve-animations` | Skills CLI copy → `.agents/skills/` | Interaction polish and motion audit; animation advice is applied conservatively under reduced-motion and restraint requirements |
| [ibelick/ui-skills](https://github.com/ibelick/ui-skills) | No valid skill manifests accepted by CLI (`SKILLS_NO_VALID_SKILLS`) | None | Inspected via CLI; no files installed | Not applicable; no valid `SKILL.md` manifest was exposed to this installer |
| [danielteles/awesome-agent-skills](https://github.com/danielteles/awesome-agent-skills) | 14; includes React, TS, a11y, i18n, design tokens and test quality | `accessibility`, `core-typescript`, `react`, `styling-and-design-tokens`, `i18n-and-localization`, `test-quality`, `architecture-and-design` | Skills CLI copy → `.agents/skills/` | Accessibility, typing, UI/i18n review, architecture and behavior-focused tests |
| [supabase/agent-skills](https://github.com/supabase/agent-skills) | 2: `supabase`, `supabase-postgres-best-practices` | Both | Skills CLI copy → `.agents/skills/` | Supabase auth/RLS/storage security and SQL/migration review |
| [wshobson/agents](https://github.com/wshobson/agents) | 185; listing output was truncated; targeted selection based on relevant backend/API/TS needs | `nodejs-backend-patterns`, `api-design-principles`, `typescript-advanced-types` | Skills CLI copy → `.agents/skills/` | Backend request handling, API contracts and TypeScript type design |
| [obra/superpowers](https://github.com/obra/superpowers) | 15; includes TDD, debugging, verification and planning | `test-driven-development`, `systematic-debugging`, `verification-before-completion`, `writing-plans` | Skills CLI copy → `.agents/skills/` | Test-first changes, root-cause investigation, evidence-based validation and planning |
| [mattpocock/skills](https://github.com/mattpocock/skills) | 40; includes codebase design and TDD | `codebase-design`, `tdd` | Skills CLI copy → `.agents/skills/` | Deep module/seam reasoning and test design |
| [vercel-labs/open-agents](https://github.com/vercel-labs/open-agents) | 7; includes `baseline-ui`, `frontend-design`, browser and review skills | `baseline-ui` | Skills CLI copy → `.agents/skills/` | UI baseline checklist: accessible controls, tokens, restraint, responsive layout |

## Installed manifest inventory and verification

The 26 installed names are: `accessibility`, `api-design-principles`, `architecture-and-design`, `baseline-ui`, `codebase-design`, `core-typescript`, `emil-design-eng`, `frontend-design`, `i18n-and-localization`, `improve-animations`, `nodejs-backend-patterns`, `react`, `styling-and-design-tokens`, `supabase`, `supabase-postgres-best-practices`, `systematic-debugging`, `tdd`, `test-driven-development`, `test-quality`, `theme-factory`, `typescript-advanced-types`, `vercel-react-best-practices`, `verification-before-completion`, `web-design-guidelines`, `webapp-testing`, and `writing-plans`.

Duplicate names were resolved by the installer's final tracked source: `frontend-design` is from `anthropics/skills`; `baseline-ui` is from `vercel-labs/open-agents`. `skills-lock.json` and `npx --yes skills list --json` are the installer records. Skills were read selectively for the actual engineering scope: architecture/React/TypeScript, a11y, i18n, tokens, Supabase/Postgres, API/backend, testing/debugging, and visual/motion guidance. `theme-factory` concerns themed artifacts and was not used to impose a theme on the app.

## How the guidance was applied

- Preserve the current modular monolith and existing adapters/contracts; make focused improvements rather than introducing a new stack.
- Keep user-visible changes tied to existing localization dictionaries, use locale-sensitive formatting, and preserve RTL direction semantics.
- Treat accessible names, keyboard/focus behavior, reduced motion, and responsive reflow as correctness requirements.
- Keep Supabase authorization at the signed-in user JWT/RLS boundary; do not broaden privileged service-role use.
- Test at public behavior seams and require fresh command output before claiming validation.
- Avoid decorative motion, excessive effects, and visual changes not grounded in the financial/inventory product context.
