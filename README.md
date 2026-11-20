# 🗓️ ScheduleSync

[![FastAPI](https://img.shields.io/badge/FastAPI-0.115+-009688.svg?style=flat&logo=FastAPI&logoColor=white)](https://fastapi.tiangolo.com)
[![Python](https://img.shields.io/badge/Python-3.10+-3776AB.svg?style=flat&logo=python&logoColor=white)](https://www.python.org)
[![Supabase](https://img.shields.io/badge/Supabase-PostgreSQL-3ECF8E.svg?style=flat&logo=supabase&logoColor=white)](https://supabase.com)
[![Netlify](https://img.shields.io/badge/Netlify-Ready-00C7B7.svg?style=flat&logo=netlify&logoColor=white)](https://www.netlify.com)
[![Docker](https://img.shields.io/badge/Docker-Ready-2496ED.svg?style=flat&logo=docker&logoColor=white)](https://www.docker.com)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

**ScheduleSync** is a full-stack web application designed for university students to aggregate academic timetables, identify overlapping courses, and calculate real-time common free times for project teams, study groups, and clubs.

---

## 📑 Table of Contents

- [Architecture](#-architecture)
- [Key Features](#-key-features)
- [Tech Stack](#-tech-stack)
- [Quickstart & Local Setup](#-quickstart--local-setup)
- [Supabase Integration](#-supabase-database-setup)
- [Netlify Deployment](#-deploying-to-netlify)
- [API Reference](#-api-endpoints)
- [Automated Testing](#-testing)
- [Project Structure](#-project-structure)
- [License](#-license)

---

## ⚡ Architecture

```text
                           ┌───────────────────────────────────────────────┐
                           │               Netlify Edge CDN                │
                           └──────────────────────┬────────────────────────┘
                                                  │
                            ┌─────────────────────┴───────────────────────┐
                            │                                             │
                      Static Assets                               Serverless API
               (/static/*, CSS, JS, Fonts)                 (FastAPI via Mangum Adapter)
                            │                                             │
                            ▼                                             ▼
                      Browser Client                             app/main.py (ASGI)
                    (Dark Theme SPA)                                      │
                                                                          ▼
                                                                Database Router Proxy
                                                              (app/database.py Connection)
                                                                          │
                                                  ┌───────────────────────┴───────────────────────┐
                                                  │                                               │
                                                  ▼                                               ▼
                                         Supabase PostgreSQL                               Local SQLite
                                         (Production Database)                         (Offline / Local Dev)
```

---

## 🌟 Key Features

- 🔐 **Authentication & Student Profiles:** Secure JWT-based session management and `bcrypt` password hashing with customizable profiles (registration number, campus, avatars).
- 📅 **Interactive Academic Timetable Editor:**
  - **Visual 5×11 Slot Grid:** Instant slot toggling (Monday–Friday, 8:00 AM – 5:35 PM) with standard university slot codes (`A1`, `B1`, `L1–L58`).
  - **One-Click Batch Actions:** Quick buttons to *Mark All Free* or *Mark All Busy*.
  - **Computer Vision OCR Uploader:** Upload timetable screenshots; automatically scans course cells using OpenCV and Tesseract OCR to populate the matrix.
- 👥 **Student Social Network:**
  - Instant student search by name, username, or registration number.
  - Send, accept, and decline friend requests.
  - Multi-select friend comparison to immediately view shared availability.
- 👥 **Project Teams & Study Groups:**
  - Create study groups with unique, shareable invite codes (e.g. `HACK26`, `STUDY4`).
  - Manage member roles (Admin / Member).
  - Calculate aggregated group availability heatmaps with 100% free meeting windows.
- 🔥 **Availability Heatmap Engine:**
  - 5-stop color gradient indicating free/busy ratios (Green = 100% Free, Amber = Partial, Red = All Busy).
  - Interactive cell inspection modal displaying exact lists of available vs. in-class members.
  - Recommendation banner highlighting optimal common meeting slots.
- 🔗 **Public Share Links:** Generate expiring, tokenized links to share read-only heatmaps with external collaborators (`/share/<token>`).
- 🗄️ **Dual Database Engine:** Native support for cloud **Supabase (PostgreSQL)** with automatic fallback to local SQLite for offline development.

---

## 🛠️ Tech Stack

| Layer | Technology |
|---|---|
| **Backend Framework** | FastAPI (Python 3.10+) |
| **Serverless Adapter** | Mangum (ASGI adapter for AWS Lambda & Netlify Functions) |
| **Database** | Supabase (PostgreSQL 14+) with SQLite fallback |
| **Database Driver** | `psycopg2-binary` (PostgreSQL) / `sqlite3` (Standard library) |
| **Authentication** | PyJWT (HMAC-SHA256) + Passlib/Bcrypt |
| **Computer Vision** | OpenCV (`opencv-python-headless`) + PyTesseract |
| **Frontend** | Vanilla JS (ES6+), HTML5, Tailwind CSS, Custom Dark Theme CSS |
| **Deployment** | Netlify (Serverless), Docker, Render, Railway |

---

## 🚀 Quickstart & Local Setup

### 1. Clone the Repository
```bash
git clone https://github.com/EmdyMC/ScheduleSync.git
cd ScheduleSync
```

### 2. Install Dependencies
```bash
pip install -r requirements.txt
```

### 3. Configure Environment Variables (Optional)
To connect to **Supabase**, set `DATABASE_URL` in your environment or a `.env` file:
```env
DATABASE_URL=postgresql://postgres:[PASSWORD]@db.[PROJECT-REF].supabase.co:5432/postgres
SECRET_KEY=your-production-secret-jwt-key
```
*(If `DATABASE_URL` is omitted, the application automatically uses a local SQLite database at `schedulesync.db`).*

### 4. Seed Database with Initial Data
```bash
python database/seed_data.py
```

### 5. Run the Application
```bash
python run.py
```

- **Web Dashboard:** [http://127.0.0.1:8000](http://127.0.0.1:8000)
- **Interactive Swagger API Docs:** [http://127.0.0.1:8000/docs](http://127.0.0.1:8000/docs)
- **Alternative ReDoc Docs:** [http://127.0.0.1:8000/redoc](http://127.0.0.1:8000/redoc)

---

## 🗄️ Supabase Database Setup

1. Create a free project at [supabase.com](https://supabase.com).
2. Open the **SQL Editor** in your Supabase dashboard and run the script in [`database/supabase_schema.sql`](database/supabase_schema.sql).
3. Copy your project connection URI from **Project Settings > Database** (use port `5432` or the transaction pooler on port `6543`).
4. Set the `DATABASE_URL` environment variable in your deployment platform or `.env` file:
   ```env
   DATABASE_URL=postgresql://postgres:[PASSWORD]@db.[PROJECT-REF].supabase.co:5432/postgres
   ```
5. For full instructions, see [docs/SUPABASE_SETUP.md](docs/SUPABASE_SETUP.md).

---

## ☁️ Deploying to Netlify

ScheduleSync is pre-configured for one-click deployment on **Netlify** using [`netlify.toml`](netlify.toml) and [`netlify/functions/api.py`](netlify/functions/api.py).

### Deployment Steps:
1. Push your repository to GitHub.
2. In the [Netlify Dashboard](https://app.netlify.com), click **"Add new site" &rarr; "Import an existing project"** and select your repository.
3. In **Site configuration > Environment variables**, add:
   - `DATABASE_URL`: Your Supabase connection string.
   - `SECRET_KEY`: A secure random string for JWT signing.
4. Click **Deploy site**. Netlify will build and deploy the application automatically.
5. For details, see [docs/NETLIFY_DEPLOYMENT.md](docs/NETLIFY_DEPLOYMENT.md).

### Alternative: Docker Deployment
A production-ready [`Dockerfile`](Dockerfile) is included:
```bash
docker build -t schedulesync .
docker run -p 8000:8000 -e DATABASE_URL="<your-supabase-url>" schedulesync
```

---

## 📡 API Endpoints

| Category | Endpoint | Method | Description |
|---|---|---|---|
| **Auth** | `/api/auth/register` | `POST` | Create a new student account |
| **Auth** | `/api/auth/login` | `POST` | Authenticate and obtain JWT token |
| **Auth** | `/api/auth/me` | `GET` | Get current authenticated user profile |
| **Auth** | `/api/auth/profile` | `PUT` | Update profile details |
| **Timetable** | `/api/timetable/my-slots` | `GET` | Get current user's 5×11 timetable slots |
| **Timetable** | `/api/timetable/update-slots` | `POST` | Save/upsert timetable slots |
| **Timetable** | `/api/timetable/upload-ocr` | `POST` | Upload screenshot and extract slots via OCR |
| **Timetable** | `/api/timetable/clear-slots` | `POST` | Reset all slots to free |
| **Friends** | `/api/friends` | `GET` | List friends, incoming and outgoing requests |
| **Friends** | `/api/friends/search` | `GET` | Search students by name/reg no |
| **Friends** | `/api/friends/request` | `POST` | Send a friend request |
| **Friends** | `/api/friends/respond` | `POST` | Accept or reject a friend request |
| **Groups** | `/api/groups` | `GET` | List user's groups |
| **Groups** | `/api/groups` | `POST` | Create a new study group |
| **Groups** | `/api/groups/join` | `POST` | Join a group using an invite code |
| **Groups** | `/api/groups/{id}/heatmap` | `GET` | Generate availability heatmap for a group |
| **Compare** | `/api/compare` | `GET` | Compare free times between selected friends |
| **Share** | `/api/share/create` | `POST` | Generate a tokenized public share link |
| **Share** | `/api/share/{token}` | `GET` | Read-only public heatmap by token |

---

## 🧪 Testing

The repository includes an automated test suite verifying core API flows:
```bash
python tests/test_api.py
```

Expected output:
```text
PASS: Root / renders 200 OK
PASS: Auth /api/auth/login returns token for Michael
PASS: Timetable slots retrieved with 5x11 matrix
PASS: Heatmap 5x11 grid computed for 5 members with 4 free slots
PASS: Friends API returned 5 friends
PASS: Groups API returned 2 groups
PASS: Public share link /api/share/demo-team04 works!

ALL BACKEND & API TESTS PASSED SUCCESSFULLY!
```

---

## 📁 Project Structure

```text
ScheduleSync/
├── app/
│   ├── config.py           # App configuration, env vars & slot matrices
│   ├── database.py         # Database connection proxy (Supabase PG + SQLite)
│   ├── auth.py             # Bcrypt hashing & JWT token handling
│   ├── schemas.py          # Pydantic request/response validation schemas
│   ├── ocr_service.py      # OpenCV & Tesseract OCR timetable parser
│   ├── heatmap_service.py  # Free-time relational aggregation engine
│   ├── routers/            # Modular FastAPI route handlers
│   │   ├── auth_router.py
│   │   ├── compare_router.py
│   │   ├── friends_router.py
│   │   ├── groups_router.py
│   │   ├── share_router.py
│   │   └── timetable_router.py
│   ├── static/             # Frontend static assets
│   │   ├── css/style.css   # Dark theme styles & heatmap color rules
│   │   └── js/app.js       # Client SPA logic
│   └── templates/          # Jinja2 HTML templates
│       ├── index.html      # Main dashboard SPA template
│       └── share.html      # Read-only public heatmap view
├── database/
│   ├── supabase_schema.sql # Production PostgreSQL schema for Supabase
│   ├── schema.sql          # Local SQLite development schema
│   ├── seed_data.py        # Database seeder with realistic test schedules
│   └── precomputed_timetables.json # Precomputed timetable matrices
├── docs/
│   ├── SUPABASE_SETUP.md      # Supabase setup & connection guide
│   ├── NETLIFY_DEPLOYMENT.md  # Step-by-step Netlify deployment guide
│   └── AWS_DEPLOYMENT.md      # AWS production reference
├── netlify/
│   └── functions/
│       └── api.py          # Mangum ASGI adapter for Netlify Functions
├── Dockerfile              # Container definition with OCR pre-installed
├── netlify.toml            # Netlify build config & redirect rules
├── Procfile                # Heroku / Railway process definition
├── render.yaml             # Render infrastructure specification
├── requirements.txt        # Python package dependencies
├── run.py                  # Local server entrypoint
└── README.md               # Project documentation
```

---

## 📜 License

Distributed under the MIT License.
