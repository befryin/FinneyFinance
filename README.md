# Finney

A comprehensive, **local-first** personal finance application for tracking your entire financial life—from everyday expense tracking and multi-account ledger management to investment portfolio tracking, distribution analysis, and adjusted cost base (ACB) calculations.

**Your data stays private on your own computer.** Finney runs locally on your machine and stores your financial records in a local SQLite database (`data/finney.db`)—nothing is uploaded to a third-party cloud service.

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
- **Easy to start and stop:** Finney runs whenever Docker Desktop is running (and starts back up automatically unless you stop it). You can stop it at any time with a single command or by clicking **Stop** in Docker Desktop.
- **Internet access:** Only used when you click to refresh stock/ETF prices, fetch exchange rates, or load news feeds.

---

## Easy Installation Guide (Recommended — Using Docker)

This is the easiest way to install and run Finney, even if you have never used Docker before.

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

#### Option A: Download as a ZIP (No Git required)
1. Click the green **`<> Code`** button at the top of this GitHub page and select **Download ZIP**.
2. Extract (unzip) the folder somewhere convenient, such as:
   - **Windows:** `C:\Users\<YourName>\Documents\FinneyFinance`
   - **Mac:** `/Users/<YourName>/Documents/FinneyFinance`
   *(If the unzipped folder is named `FinneyFinance-main`, you can rename it to `FinneyFinance`.)*

#### Option B: Clone with Git
If you have Git installed, open **PowerShell** (Windows) or **Terminal** (Mac) and run:
```bash
git clone https://github.com/befryin/FinneyFinance.git
cd FinneyFinance
```

---

### Step 3: Open a Terminal in the `FinneyFinance` Folder

- **On Windows:** Open the `FinneyFinance` folder in File Explorer, hold **Shift**, right-click an empty space inside the folder, and choose **Open PowerShell window here** (or **Open in Terminal**).
- **On Mac:** Open the **Terminal** app (press `Cmd + Space`, type `Terminal`, press Enter), type `cd ` (with a space after `cd`), drag the `FinneyFinance` folder from Finder into the Terminal window, and press **Enter**.

---

### Step 4: Create the Local Configuration File (`.env`)

Finney needs a small configuration file containing a private random key (`JWT_SECRET`) used to secure your login session on your computer. Run the command below for your system to generate it automatically:

#### On Windows (PowerShell)
```powershell
$secret = -join ((48..57) + (65..90) + (97..122) | Get-Random -Count 48 | ForEach-Object {[char]$_})
"PORT=3030`nJWT_SECRET=$secret" | Out-File -Encoding ascii -FilePath "artifacts\finney-api\.env"
```

#### On Mac (Terminal)
```bash
printf "PORT=3030\nJWT_SECRET=%s\n" "$(openssl rand -hex 32)" > artifacts/finney-api/.env
```

> [!TIP]
> You only need to do Step 4 once. Keep `artifacts/finney-api/.env` safe—if you change `JWT_SECRET` later, you will just need to sign in again in the browser.

---

### Step 5: Start Finney

Make sure **Docker Desktop** is open and running, then run this command in your terminal inside the `FinneyFinance` folder:

```bash
docker compose up --build -d
```

- **First run:** This will take **2 to 5 minutes** while Docker downloads the required runtime images and builds Finney. You will see progress lines scrolling—this is completely normal.
- **Future starts:** Once built, starting Finney takes only a few seconds.

When the command finishes and returns to the prompt, Finney is running!

---

### Step 6: Open Finney in Your Browser

Open Chrome, Safari, Edge, or Firefox and go to:

```text
http://localhost:7575
```

On your very first visit, you will be prompted to create your local administrator username and password. After signing in, you can begin adding accounts, importing statements, or exploring the app.

---

### Everyday Use: Stopping, Starting, and Updating Finney

Run these commands from inside your `FinneyFinance` folder (or use the Start/Stop buttons inside the **Containers** tab of Docker Desktop):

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
- **Backup Option 2 (File copy):** Stop Finney (`docker compose down`) and copy `data/finney.db` to an external drive or encrypted backup location.
- **Restore:** Use **Settings → Import Backup** in the web app, or place your backed-up `finney.db` back into the `data/` folder before starting Finney.

### Resetting Data
To wipe everything and start fresh:
1. **Via the Web UI:** Go to **Settings → Danger Zone → Clear All Data**.
2. **Via the Filesystem:** Run `docker compose down`, delete `data/finney.db`, and run `docker compose up -d`.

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
| `docker compose` says Docker daemon is not running | Open **Docker Desktop** and wait until it shows **Engine running** before running the command. |
| `JWT_SECRET environment variable is required` | Make sure you completed **Step 4** and that `artifacts/finney-api/.env` exists and contains `JWT_SECRET=...`. |
| Port `7575` is already in use | Change `"7575:80"` in `docker-compose.yml` to another port such as `"8080:80"`, then run `docker compose up -d`. |
| Prices not loading | Ensure the `finney-api` container (or dev API server) is running and your machine has internet access. |
| App shows a blank page | Check container logs (`docker compose logs -f`) or browser DevTools console for errors. |
