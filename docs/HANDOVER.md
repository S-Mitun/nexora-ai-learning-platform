# Moving Nexora to another laptop

Work from 17R onward continues on branch `feature/nexora-17r-onward`. Stages 01R to 16R are finished
on `feature/nexora-development` (last commit `6d75225`), which the new branch starts from.

## Where the work stands (2026-12-14)
One loop first: Gap Map, Run My Mistake (subnetting), Alone Score. Read `PROJECT_STATE.md`, then
`docs/reports/LOOP-gap-map-run-my-mistake.md`.
- Seven database changes wait to be applied, in time order: `20261214133000_u5_limits` to `20261215090000_loop`.
  Until then the Gap Map works, but lab answers, "how sure" and help are not kept.
- Parked branches: `wip/visuals`, `wip/multilingual`, `wip/coach`, `wip/mastery`, `wip/labs`. Untested, not merged.
- Use one laptop at a time: pull before you start, push when you stop. The U3 work on the old laptop must not be pushed
  to this branch: U3 was built again here.

## What git already carries
All code, tests, migrations, docs, reports, trackers, `CLAUDE.md` (the rules Claude Code follows),
`.mcp.json` (Supabase MCP for project `gvifojdlxdfquwkbhbuk`) and `.claude/launch.json` (dev servers).
The agreed 17R plan is in `docs/plans/17R-virtual-labs-plan.md`.

## What git does NOT carry (copy it yourself)
| Item | Where it is now | How to move it |
|---|---|---|
| `backend/.env` | repo folder, ignored by git | Copy privately (USB drive or a password manager). Never by git, chat or email. |
| `frontend/.env.local` | repo folder, ignored by git | Same as above. |
| Trained models and datasets (about 170 MB) | `D:\NexoraData` | Copy the whole folder. Easiest: put it next to the repo folder (for example `D:\AIProjects\NexoraData`), found automatically. Any other place: set `NEXORA_DATA_DIR` in `backend/.env` (and as an environment variable for the `ml/` scripts). Model folders and link labels follow it. |
| Claude Code chat history | this laptop only | Does not move. The rules from it are now in `CLAUDE.md` ("Owner's working rules"). |

## Accounts the new laptop needs
- **GitHub**: push access to `S-Mitun/nexora-ai-learning-platform`. Either sign in to the owner's
  GitHub on that laptop, or add the friend's GitHub account as a collaborator
  (repo Settings, Collaborators). Set `git config user.name` / `user.email` so commits show who made them.
- **Supabase**: the account used by the Supabase MCP must have access to project **nexora-dev**
  (`gvifojdlxdfquwkbhbuk`). Either sign in with the owner's Supabase account, or invite the friend's
  account to the organization (Organization settings, Team). The first MCP call opens a browser
  sign-in.
- **Groq, Gemini, Sarvam, Hugging Face**: the keys in `backend/.env` belong to the owner's free
  accounts and keep working on any machine. Free-tier limits are shared if both laptops use them.
- **Google sign-in** for the app: nothing to change. It redirects through Supabase to
  `http://localhost:5173`, which works on any laptop.

## Software to install
1. Git, Node 26 with npm 11, Anaconda (or Miniconda).
2. Python env (3.12):
   ```powershell
   conda create -n nexora-ai python=3.12 -y
   ```
   ```powershell
   conda activate nexora-ai; pip install -e "backend[dev,ai,ml,ocr]"
   ```
3. Frontend packages:
   ```powershell
   npm --prefix frontend ci
   ```
4. Optional: Tesseract OCR (set `TESSERACT_CMD` in `backend/.env`), Ollama (local fallback model).
5. If the Python path is not `D:/anaconda/envs/nexora-ai/python.exe`, change it in
   `.claude/launch.json` and in the Environment table and commands of `CLAUDE.md`.

## Check it works
```powershell
cd backend; python -m pytest -q
```
```powershell
npm --prefix frontend test
```
Expected on 2026-12-14: 1011 backend tests and 564 frontend tests pass. On a laptop with 16 GB or less, run the
frontend tests with `npx vitest run --minWorkers=1 --maxWorkers=2`: with all workers they time out for no real reason. Then start both dev servers from
Claude Code's preview tool and sign in at `http://localhost:5173`.

## First message to Claude Code on the new laptop
"Read CLAUDE.md, PROJECT_STATE.md, MASTER_PROMPT_TRACKER.md, docs/HANDOVER.md and
docs/reports/LOOP-gap-map-run-my-mistake.md, then go on with the loop on feature/nexora-17r-onward."
