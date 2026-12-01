# Finney

A comprehensive, **local-first** personal finance application for tracking your entire financial life—from everyday expense tracking and multi-account ledger management to investment portfolio tracking, distribution analysis, and adjusted cost base (ACB) calculations.

**Your data stays private on your own computer.** Finney runs locally on your machine and stores your financial records in a local SQLite database (`data/finney.db`)—nothing is uploaded to a third-party cloud service.

> **Ready to install?** Download the latest version from the [**Finney Releases Page**](https://github.com/befryin/FinneyFinance/releases/latest) and follow the step-by-step guide below.

---

## How Finney Works on Your Machine (and What Docker Is)

### What is Docker?
Think of **Docker** as a lightweight, self-contained "app box" (called a **container**). Normally, running a web application like Finney requires manually installing multiple developer tools (Node.js, package managers, a web server, build tools) and keeping their versions in sync.

**Docker Desktop** handles all of that automatically. It runs Finney inside two tiny, isolated containers on your computer:
1. **The Finney App (Frontend)** — the visual interface you open in your regular web browser (Chrome, Safari, Edge, Firefox) at `http://localhost:7575`.
2. **The Finney Server (Backend API)** — a background service on your computer that saves your data to your local database file and fetches stock/ETF quotes when you request them.

### How it behaves on your computer
- **No cloud account required:** Finney runs directly on your Windows PC or Mac. `localhost:7575` simply means "port 7575 on *this* computer."
- **Your data lives in a normal folder:** Even though Finney runs inside Docker, your database is saved directly in the `data/finney.db` file inside your `FinneyFinance` folder. If you update Finney or restart your computer, your data is still right there.
- **Easy to start and stop:** Finney runs whenever Docker Desktop is running (and starts back up automatically unless you stop it). You can stop it at any time with a double-click (`stop-finney.bat` on Windows), a single command, or the **Stop** button in Docker Desktop.
- **Internet access:** Only used when you click to refresh stock/ETF prices, fetch exchange rates, or load news feeds.

---

## Easy Installation Guide (Recommended — Using Docker)

This is the easiest way to install and run Finney, even if you have never used Docker or a command line before.

### Step 1: Install Docker Desktop

#### On Windows
1. Download **Docker Desktop for Windows** from [docker.com/products/docker-desktop](https://www.docker.com/products/docker-desktop/).
2. Double-click the downloaded installer and follow the prompts (leave **Use WSL 2 instead of Hyper-V** checked if asked).
3. Restart your computer if prompted.
4. Open **Docker Desktop** from the Start Menu and wait until the bottom-left status bar says **Engine running** (green). You do **not** need to create or sign in to a Docker account—you can click **Skip** if prompted.

#### On Mac
1. Download **Docker Desktop for Mac** from [docker.com/products/docker-desktop](https://www.docker.com/products/docker-desktop/).
   - Choose **Apple Silicon** for M1/M2/M3/M4 Macs, or **Intel Chip** for older Macs (check via **Apple menu () → About This Mac**).
2. Open the downloaded `.dmg` file and drag the **Docker** icon into your **Applications** folder.
3. Open **Docker** from Applications, allow any system permissions it requests, and wait until the whale icon in the top menu bar stops animating and says **Docker Desktop is running**. You can skip signing in.

---

### Step 2: Download Finney

#### Option A: Download from Releases (Easiest — No Git required)
1. Go to the [**Finney Latest Release**](https://github.com/befryin/FinneyFinance/releases/latest) page.
2. Under **Assets**, click **`Source code (zip)`** to download Finney.
3. Extract (unzip) the downloaded ZIP file somewhere convenient, such as:
   - **Windows:** Right-click the ZIP file → **Extract All…** → extract to `C:\Users\<YourName>\Documents\FinneyFinance`
   - **Mac:** Double-click the ZIP file to unzip it, then move the folder to `/Users/<YourName>/Documents/FinneyFinance`

#### Option B: Clone with Git
If you have Git installed, open **PowerShell** (Windows) or **Terminal** (Mac) and run:
```bash
git clone https://github.com/befryin/FinneyFinance.git
cd FinneyFinance
```

---

### Step 3: Start Finney

#### On Windows — Option 1 (Easiest, No PowerShell Needed!)
You do **not** need to type any commands on Windows:
1. Make sure **Docker Desktop** is open and says **Engine running** (green).
2. Open your extracted `FinneyFinance` folder in File Explorer.
3. Double-click **`start-finney.bat`**.
   - If Windows SmartScreen shows a blue *"Windows protected your PC"* popup, click **More info** → **Run anyway** (this appears for any `.bat` script downloaded from the internet).
   - `start-finney.bat` will automatically create your private local security key (`artifacts\finney-api\.env`), build and start Finney in Docker (**2–5 minutes** on the very first run, only a few seconds after that), and automatically open **`http://localhost:7575`** in your browser!
4. Whenever you want to stop Finney, double-click **`stop-finney.bat`** in the same folder.

---

#### On Windows — Option 2 (Manual Setup Using PowerShell)

> [!NOTE]
> **What is PowerShell and how do I run it?**
> **PowerShell** is Windows' built-in text command window (a modern version of Command Prompt). Instead of clicking buttons, you paste a line of text and press **Enter** to tell Windows to run a task.
>
> **How to open PowerShell inside your `FinneyFinance` folder:**
> 1. Open your extracted `FinneyFinance` folder in **File Explorer**.
> 2. Click the **address bar** at the top of the File Explorer window (where the folder path like `C:\Users\...\FinneyFinance` is shown), type `powershell`, and press **Enter**.
>    *(Alternatively, right-click an empty space inside the folder and click **Open in Terminal**, or hold **Shift** + right-click and choose **Open PowerShell window here**.)*
> 3. A blue or black window will open—that is PowerShell. To run any command below, copy it, **right-click** inside the PowerShell window (or press `Ctrl + V`) to paste it, and press **Enter**.

1. **Create the local configuration file (`artifacts\finney-api\.env`):**
   - **With PowerShell:** Paste these two lines into PowerShell and press **Enter**:
     ```powershell
     $secret = -join ((48..57) + (65..90) + (97..122) | Get-Random -Count 48 | ForEach-Object {[char]$_})
     "PORT=3030`nJWT_SECRET=$secret" | Out-File -Encoding ascii -FilePath "artifacts\finney-api\.env"
     ```
   - **Or with Notepad (no PowerShell needed for this step):** Open **Notepad**, paste the two lines below (replacing the secret with any long random string of letters and numbers), and click **File → Save As…** → navigate to `FinneyFinance\artifacts\finney-api\`, change **Save as type** to **All Files (`*.*`)**, and save the file as `.env`:
     ```text
     PORT=3030
     JWT_SECRET=replace-this-with-any-long-random-phrase-or-characters
     ```
2. **Start Finney:** Make sure Docker Desktop is running, then run this in PowerShell:
   ```powershell
   docker compose up --build -d
   ```
   *(First run takes **2–5 minutes**; future starts take only a few seconds.)*

---

#### On Mac (Using Terminal)
1. Open the **Terminal** app (press `Cmd + Space`, type `Terminal`, and press **Enter**).
2. Type `cd ` (with a space after `cd`), drag your extracted `FinneyFinance` folder from Finder into the Terminal window, and press **Enter**.
3. Create your local configuration file (you only need to do this once):
   ```bash
   printf "PORT=3030\nJWT_SECRET=%s\n" "$(openssl rand -hex 32)" > artifacts/finney-api/.env
   ```
4. Make sure **Docker Desktop** is open and running, then start Finney:
   ```bash
   docker compose up --build -d
   ```
   *(First run takes **2–5 minutes** while Docker downloads and builds Finney; future starts take only a few seconds.)*

---

### Step 4: Open Finney in Your Browser

Open Chrome, Safari, Edge, or Firefox and go to:

```text
http://localhost:7575
```

On your very first visit, you will be prompted to create your local administrator username and password. After signing in, you can begin adding accounts, importing statements, or exploring the app.

---

### Everyday Use: Stopping, Starting, and Updating Finney

On **Windows**, you can simply double-click `start-finney.bat` or `stop-finney.bat`. You can also use the Start/Stop buttons in the **Containers** tab of Docker Desktop, or run these commands from inside your `FinneyFinance` folder:

| What you want to do | Command |
|---|---|
| **Stop Finney** | `docker compose down` |
| **Start Finney again** | `docker compose up -d` |
| **Update & rebuild after downloading a newer version** | `docker compose up --build -d` |
| **View live logs (for troubleshooting)** | `docker compose logs -f` |

---

## Database Persistence & Backups

All of your accounts, holdings, and transactions are saved in a single SQLite file on your computer:

```text
FinneyFinance/data/finney.db
```

- **Backup Option 1 (Web UI):** Open Finney → **Settings** → **Export Backup (JSON)** to save a backup file anywhere you like.
- **Backup Option 2 (File copy):** Stop Finney (`stop-finney.bat` or `docker compose down`) and copy `data/finney.db` to an external drive or encrypted backup location.
- **Restore:** Use **Settings → Import Backup** in the web app, or place your backed-up `finney.db` back into the `data/` folder before starting Finney.

### Resetting Data
To wipe everything and start fresh:
1. **Via the Web UI:** Go to **Settings → Danger Zone → Clear All Data**.
2. **Via the Filesystem:** Stop Finney, delete `data/finney.db`, and start Finney again.

---

## Customizing Ports or Data Folder (Optional)

You can adjust how Docker runs Finney by editing `docker-compose.yml`:
- **Change the browser port (default `7575`):** Update `ports:` under `finney-core`:
  ```yaml
  ports:
    - "8080:80"  # Access Finney at http://localhost:8080
  ```
- **Store `finney.db` in a different folder:** Update `volumes:` under `finney-api`:
  ```yaml
  volumes:
    - /path/to/your/folder:/app/data
  ```

---

## Developer Setup (Running Without Docker)

If you want to develop on Finney directly without Docker:

### Prerequisites
- [Node.js](https://nodejs.org/) (v18 or newer recommended)
- [pnpm](https://pnpm.io/) (v8.x or higher)

### Architecture
This is a full-stack monorepo:
- **Frontend (`artifacts/finney-core`)**: React app built with Vite, TailwindCSS, and Radix/shadcn.
- **Backend (`artifacts/finney-api`)**: Express API server for quotes, imports, backups, and SQLite persistence via Drizzle ORM.
- **Database Library (`lib/db`)**: Shared Drizzle schemas, migrations, and SQLite connector.
- **Finance Logic Library (`lib/finance-logic`)**: Shared financial calculations (XIRR, returns, Modified Dietz, ACB, deduplication, and sorting).
- **Sandbox (`artifacts/mockup-sandbox`)**: Development sandbox for UI testing.

### Install & Configure
```bash
git clone https://github.com/befryin/FinneyFinance.git
cd FinneyFinance
pnpm install
```

Create `artifacts/finney-api/.env`:
```bash
PORT=3030
JWT_SECRET=specify_a_strong_random_secret_here
# Optional: comma-separated list of additional allowed CORS origins
# ALLOWED_ORIGINS=https://my-production-domain.com
```

### Run Development Servers
From the root directory:
```bash
pnpm -r run dev
```

Or run them in separate terminals:

**Terminal 1 — API Server:**
```bash
# macOS / Linux
PORT=3030 pnpm --filter @workspace/finney-api run dev

# Windows (PowerShell)
$env:PORT=3030; pnpm --filter @workspace/finney-api run dev
```

**Terminal 2 — Frontend:**
```bash
# macOS / Linux
PORT=5174 pnpm --filter @workspace/finney-core run dev

# Windows (PowerShell)
$env:PORT=5174; pnpm --filter @workspace/finney-core run dev
```

### Type Checking & Production Build
```bash
pnpm run typecheck
pnpm run build
```

---

## Proxy Security Allowlist

For security, the server's file proxy (`/api/proxy-file`) only fetches external data (such as ETF distribution files or RSS news feeds) from trusted domains:
- **Auto-Allowed Domains:** Yahoo Finance, Google Finance, Stooq, Financial Modeling Prep, and any configured RSS feeds are authorized automatically.
- **Custom Domains:** Manage additional trusted domains under **Settings → Integrations → Proxy Security Allowlist**.

## Investment Ticker Format

- **Canadian stocks / ETFs:** Use the `.TO` suffix (e.g., `XIU.TO`, `VGRO.TO`, `RY.TO`)
- **US stocks / ETFs:** Use plain symbols (e.g., `AAPL`, `VTI`, `MSFT`)
- **Benchmarks:** TSX `^GSPTSE`, S&P 500 `^GSPC`

## Troubleshooting

| Problem | Fix |
|---|---|
| `docker compose` says Docker daemon is not running | Open **Docker Desktop** and wait until it shows **Engine running** before running the command or double-clicking `start-finney.bat`. |
| `JWT_SECRET environment variable is required` | Make sure `artifacts/finney-api/.env` exists and contains `JWT_SECRET=...` (running `start-finney.bat` on Windows creates it automatically). |
| Port `7575` is already in use | Change `"7575:80"` in `docker-compose.yml` to another port such as `"8080:80"`, then run `docker compose up -d`. |
| Prices not loading | Ensure the `finney-api` container (or dev API server) is running and your machine has internet access. |
| App shows a blank page | Check container logs (`docker compose logs -f`) or browser DevTools console for errors. |
