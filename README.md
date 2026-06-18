# Finney

A comprehensive, local-first application for tracking your entire financial life—from everyday expense tracking and multi-account ledger management to advanced investment portfolio tracking, distribution analysis, and adjusted cost base (ACB) calculations. 

Data is stored locally in your browser (IndexedDB) and persisted in a local server-side database (SQLite), ensuring nothing leaves your machine.

## Architecture

This is a full-stack application organized as a monorepo:

- **Frontend (`artifacts/finney-core`)**: The unified Finney React application built with Vite, TailwindCSS, and Radix/shadcn. Utilizes **IndexedDB** (via Dexie) for local-first storage of transactions, accounts, and portfolios.
- **Backend (`artifacts/finney-api`)**: An Express-based API server that handles proxying file downloads, fetching stock quotes, and managing external data. Persists server-side data in a **SQLite** database using Drizzle ORM.
- **Database Library (`lib/db`)**: Shared Drizzle schemas, migrations, and database connector settings for SQLite.
- **Finance Logic Library (`lib/finance-logic`)**: Shared financial calculations (XIRR, returns, Dietz, and sorting).
- **Sandbox (`artifacts/mockup-sandbox`)**: A development sandbox for UI testing.

## Prerequisites

- [Node.js](https://nodejs.org/) (v18 or newer recommended)
- [pnpm](https://pnpm.io/) package manager (v8.x or higher)

## Getting Started

### 1. Install Dependencies

Clone the repository and install all dependencies from the root directory:

```bash
git clone https://github.com/befryin/Finney.git
cd Finney
pnpm install
```

### 2. Environment Configuration

The API server requires environment variables to run. Create a `.env` file in `artifacts/finney-api/` to specify them:

```bash
# artifacts/finney-api/.env
PORT=3030

# Mandatory: A secure random key to sign JWT tokens. 
# The server will refuse to start if this is missing.
JWT_SECRET=specify_a_strong_random_secret_here

# Optional: Comma-separated list of additional allowed CORS origins.
# (Localhost and home network IPs are allowed automatically for dev/local access)
# ALLOWED_ORIGINS=https://my-production-domain.com
```

### 3. Proxy Allowed Domains (Security Allowlist)

For security, the server's file proxy (`/api/proxy-file`) only allows fetching data (like custom ETF XLS files or RSS news feeds) from domains that are trusted. 
- **Auto-Allowed Domains**: Common domains (like Yahoo Finance, Google Finance, Stooq, Financial Modeling Prep, and any configured RSS feeds) are allowed automatically.
- **Custom Domains**: If you configure a new RSS feed or custom ETF spreadsheet URL, the server will automatically authorize the domain. If you want to allow a domain manually, go to **Settings > Integrations** in the app and add it to the **Proxy Security Allowlist**.


### 3. Run the Development Servers

The easiest way to run the entire stack concurrently is from the root directory:

```bash
pnpm -r run dev
```

If you need to run the services individually, you can start them in separate terminals:

**Terminal 1 — Start the API Server:**
```bash
# On Linux/macOS
PORT=3030 pnpm --filter @workspace/finney-api run dev

# On Windows (PowerShell)
$env:PORT=3030; pnpm --filter @workspace/finney-api run dev
```

**Terminal 2 — Start Finney (Finance & Investment Tracker):**
```bash
# On Linux/macOS
PORT=5174 pnpm --filter @workspace/finney-core run dev

# On Windows (PowerShell)
$env:PORT=5174; pnpm --filter @workspace/finney-core run dev
```
Accessible at `http://localhost:5174/`

## Docker Deployment (Production)

Finney supports containerized deployment using Docker and Docker Compose. This packages both the frontend (built and served via Nginx) and the backend (Express API server running on Node.js) into isolated, ready-to-run containers.

### Prerequisites

Ensure you have the following installed on your target machine:
- [Docker](https://docs.docker.com/get-docker/) (Engine version 20.10+)
- [Docker Compose](https://docs.docker.com/compose/install/) (Compose V2 recommended)

### Container Architecture

The deployment consists of two primary services defined in `docker-compose.yml`:
1. **`finney-api` (Backend)**:
   - Built using `Dockerfile.backend` (based on Node 20 Bookworm).
   - Serves the stock quotes proxy, data imports, and report calculations.
   - Listens on port `3030` internally.
   - Persists data to a local SQLite database (`finney.db`).
2. **`finney-core` (Frontend)**:
   - Built using `Dockerfile.frontend` (multi-stage build that compiles the React/Vite app and serves it via an Nginx Alpine container).
   - Reverses proxy configs using `nginx.conf`.
   - Exposed on the host on port `7575` by default.

---

### Step-by-Step Deployment

#### 1. Clone the Repository
```bash
git clone https://github.com/befryin/Finney.git
cd Finney
```

#### 2. Run the Stack
To build and start all containers in the background (detached mode):
```bash
docker compose up --build -d
```
> [!NOTE]
> If you are using an older version of docker-compose, run `docker-compose up --build -d` instead.

#### 3. Access the Application
Open your web browser and navigate to:
```
http://localhost:7575/
```
The frontend will load and communicate with the backend proxy automatically.

---

### Database Persistence & Backups

The API server database is stored in a SQLite file inside the container at `/app/data/finney.db`. 
To ensure this data persists when containers are recreated or updated, the `docker-compose.yml` mounts a host volume:
- Host path: `./data`
- Container path: `/app/data`

The actual SQLite database will reside in `./data/finney.db` on your host machine.
- **Backup**: Simply copy the `./data/finney.db` file or use the **Settings > Export Backup (JSON)** feature in the web interface.
- **Restore**: Restore the database file to `./data/finney.db` before starting the containers, or use the **Settings > Import Backup** feature in the web app.

---

### Custom Configuration

You can customize the ports or database locations by modifying the `docker-compose.yml` file:

- **Change Host Port**:
  If port `7575` is already in use, edit the `ports` mapping under the `finney-core` service:
  ```yaml
  ports:
    - "8080:80"  # Changes public port to 8080
  ```
- **Database Location**:
  To mount the database folder to a different path on the host:
  ```yaml
  volumes:
    - /var/lib/finney:/app/data  # Mounts to absolute host path /var/lib/finney
  ```

---

### Useful Commands

| Action | Command |
|---|---|
| **Start Services** | `docker compose up -d` |
| **Stop Services** | `docker compose down` |
| **Build & Restart** | `docker compose up --build -d` |
| **View All Logs** | `docker compose logs -f` |
| **View Backend Logs** | `docker compose logs -f finney-api` |
| **View Frontend Logs** | `docker compose logs -f finney-core` |
| **Restart a service** | `docker compose restart finney-api` |
| **Clean volumes / rebuild** | `docker compose down -v` then `docker compose up --build -d` |


## First Run & Resetting Data

On first startup, the application may seed demo data automatically (e.g., sample portfolios, stock holdings, and everyday banking accounts). 

To reset your data and start fresh:
1. **Via the Web UI**: Go to **Settings** in the app, scroll to the **Danger Zone**, and click **Clear All Data**.
2. **Via the Filesystem**: Stop the backend server/containers, delete the local `finney.db` SQLite database file (located in the `./data/` folder on your host machine or Docker volume path), and restart the server.

## Data Backup & Restore

Since all data is persisted on the backend in a SQLite database:
- **Option 1: Filesystem Backup (Recommended)**: Create a copy of the `./data/finney.db` file while the application is not writing to it. To restore, simply place the backed-up `finney.db` file back into the `./data/` folder before starting the application.
- **Option 2: Web UI Export/Import**:
  - **Backup**: Navigate to the **Settings** page in the application, and click **Export Backup (JSON)** to download a JSON file containing all tables.
  - **Restore**: Navigate to **Settings > Import Backup** and select your saved `.json` file to restore your database.

## TypeScript Type Checking

You can run TypeScript checks across the entire monorepo from the root:

```bash
pnpm run typecheck
```

## Building for Production

To build all packages for production:

```bash
pnpm run build
```

This will build the frontend and the API server. You can then serve the frontend build (`dist/` directory) with any static file server (nginx, Caddy, `serve`, etc.), and run the backend via `node artifacts/finney-api/dist/index.mjs`.

## Investment Ticker Format

For the Investment Tracking features:
- Canadian stocks / ETFs must use the `.TO` suffix: `XIU.TO`, `XAW.TO`, `RY.TO`
- US stocks use plain symbols: `AAPL`, `VTI`, `MSFT`
- TSX benchmark: `^GSPTSE`
- S&P 500 benchmark: `^GSPC`

## Troubleshooting

| Problem | Fix |
|---------|-----|
| Prices not loading | Ensure the API server is running on the correct port |
| CORS errors in browser | Use the Vite API server proxy (`/api/*`) — do not fetch Yahoo directly |
| `pnpm install` fails | Ensure Node.js ≥ 18 and pnpm ≥ 8. Also ensure you are using a compatible OS (Windows/macOS/Linux). |
| App shows blank page | Check Terminal for Vite compilation errors; check browser console |
| Seed data not appearing | Clear IndexedDB (DevTools) and refresh |
