# 🗓️ ScheduleSync

ScheduleSync is a web application that aggregates student timetables, detects schedule overlaps, and finds common free meeting times for teams and study groups.

---

## Features

- **Interactive Timetable Editor:** Toggle slots across a weekly grid or upload a timetable screenshot to extract classes with OCR.
- **Availability Heatmap:** Color-coded availability grid showing 100% free meeting windows, partial conflicts, and busy hours.
- **Friends & Groups:** Connect with peers, create project teams, and compare shared availability instantly.
- **Public Share Links:** Generate read-only links to share schedules with external collaborators.
- **Dual Database Support:** Connects to **Supabase (PostgreSQL)** in production, with automatic fallback to local SQLite for offline development.

---

## Quickstart

### 1. Install Dependencies
```bash
pip install -r requirements.txt
```

### 2. Environment Setup (Optional)
To use Supabase (PostgreSQL), create a `.env` file or export the variables:
```env
DATABASE_URL=postgresql://postgres:[PASSWORD]@db.[PROJECT-REF].supabase.co:5432/postgres
SECRET_KEY=your-secret-key
```
*If `DATABASE_URL` is omitted, ScheduleSync uses a local SQLite database (`schedulesync.db`).*

### 3. Run the App
```bash
python run.py
```
Open [http://127.0.0.1:8000](http://127.0.0.1:8000) in your browser. API docs are available at `/docs`.

---

## Deployment

### Netlify (Serverless)
The project includes `netlify.toml` and a serverless entrypoint in `netlify/functions/api.py`.
1. Connect your repository to Netlify.
2. In **Site configuration > Environment variables**, add `DATABASE_URL` (your Supabase connection URI) and `SECRET_KEY`.
3. Deploy. Detailed instructions are in [docs/NETLIFY_DEPLOYMENT.md](docs/NETLIFY_DEPLOYMENT.md).

### Docker
```bash
docker build -t schedulesync .
docker run -p 8000:8000 -e DATABASE_URL="<supabase-url>" schedulesync
```

---

## Testing

Run the test suite:
```bash
python tests/test_api.py
```

---

## License

Distributed under the MIT License.
