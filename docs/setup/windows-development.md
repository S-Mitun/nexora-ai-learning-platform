# NEXORA — Windows Development Setup Guide
**Document ID:** DOC-SETUP-001  
**Status:** Approved  
**Milestone:** 02  
**Target Environment:** Windows 11, PowerShell 7 / Windows PowerShell

---

## 1. System Requirements & Baseline
- **Operating System:** Windows 11 (64-bit).
- **Node.js:** v26.8.1 (with npm 11.19.0).
- **Python:** 3.12.x managed via Anaconda at `D:\anaconda\envs\nexora-ai`.
- **Git:** Git for Windows (v2.56.0+).
- **External Data Directory:** `D:\NexoraData`.

---

## 2. Conda & Python Environment Setup

### One-Time Conda PowerShell Registration
If running `conda` in PowerShell outputs: `conda: The term 'conda' is not recognized`:
1. Open the Windows Start Menu and launch **"Anaconda Prompt (anaconda)"**.
2. Run:
   ```cmd
   conda init powershell
   ```
3. Restart Antigravity IDE (or open a new PowerShell terminal).

### Environment Verification
To verify that the `nexora-ai` environment is active:
```powershell
conda activate nexora-ai
python --version
# Expected: Python 3.12.x (from D:\anaconda\envs\nexora-ai\python.exe)
```

### Windows App Execution Alias Fix
If running `python` launches the Microsoft Store:
1. Open Windows **Settings** (`Win + I`).
2. Go to **Apps** -> **Advanced app settings** -> **App execution aliases**.
3. Toggle **OFF** both `App Installer (python.exe)` and `App Installer (python3.exe)`.

---

## 3. Project Scaffolding & Helper Scripts

Pre-configured PowerShell helper scripts are provided in `scripts\windows\`:

| Script | Purpose |
|---|---|
| `.\scripts\windows\check-environment.ps1` | Verifies Git, Node, Python 3.12, Conda, and `D:\NexoraData`. |
| `.\scripts\windows\run-backend.ps1` | Starts the FastAPI Uvicorn server on port 8000 with hot reload. |
| `.\scripts\windows\run-frontend.ps1` | Starts the Vite development server on port 5173 with API proxying. |
| `.\scripts\windows\run-tests.ps1` | Executes both backend (pytest) and frontend (Vitest) test suites. |

---

## 4. Manual Startup Commands

### Running Backend Manually
```powershell
cd D:\AIProjects\nexora-ai-learning-platform\backend
& "D:\anaconda\envs\nexora-ai\python.exe" -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```
- API Docs: `http://localhost:8000/docs`
- Health Endpoint: `http://localhost:8000/api/v1/health`

### Running Frontend Manually
```powershell
cd D:\AIProjects\nexora-ai-learning-platform\frontend
npm run dev
```
- Web Application: `http://localhost:5173`
- The Vite proxy routes `/api/*` requests directly to `http://127.0.0.1:8000/api/*`.

