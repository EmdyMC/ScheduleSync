import os
from pathlib import Path

# Base Paths
BASE_DIR = Path(__file__).resolve().parent.parent

# Detect serverless environment
IS_SERVERLESS = bool(
    os.environ.get("AWS_LAMBDA_FUNCTION_NAME")
    or os.environ.get("NETLIFY")
    or os.environ.get("VERCEL")
)

# Database configuration: Supabase (PostgreSQL) or fallback to SQLite
raw_db_url = os.environ.get("DATABASE_URL") or os.environ.get("SUPABASE_DB_URL")
if raw_db_url and raw_db_url.startswith("postgres://"):
    raw_db_url = "postgresql://" + raw_db_url[len("postgres://"):]

DATABASE_URL = raw_db_url
IS_POSTGRES = bool(DATABASE_URL and ("postgres" in DATABASE_URL))

default_db_path = "/tmp/schedulesync.db" if IS_SERVERLESS else str(BASE_DIR / "schedulesync.db")
DATABASE_PATH = os.environ.get("DATABASE_PATH", default_db_path)
SCHEMA_PATH = BASE_DIR / "database" / "schema.sql"
SUPABASE_SCHEMA_PATH = BASE_DIR / "database" / "supabase_schema.sql"

# Security & JWT Auth
SECRET_KEY = os.environ.get("SECRET_KEY", "schedulesync-production-jwt-key-2026")
ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = 60 * 24 * 7  # 7 days

# Academic Timetable Grid Layout (5 days x 13 time slots, 8:00 AM - 7:25 PM)
DAYS = ["MON", "TUE", "WED", "THU", "FRI"]
DAYS_FULL = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]

TIME_SLOTS = [
    "08:00", "08:55", "09:50", "10:45", "11:40", "12:35",
    "Lunch",
    "14:00", "14:55", "15:50", "16:45", "17:40", "18:35"
]

TIME_RANGES = [
    "08:00 - 08:50", "08:55 - 09:45", "09:50 - 10:40", "10:45 - 11:35",
    "11:40 - 12:30", "12:35 - 13:25", "13:30 - 14:00", "14:00 - 14:50",
    "14:55 - 15:45", "15:50 - 16:40", "16:45 - 17:35", "17:40 - 18:30",
    "18:35 - 19:25"
]

LUNCH_INDEX = 6
SLOTS_PER_DAY = len(TIME_SLOTS)  # 13

# Primary VIT Slot Codes per cell (for display in the manual schedule editor)
SLOT_CODES = [
    # MON
    ["A1 / L1", "F1 / L2", "D1 / L3", "TB1 / L4", "TG1 / L5", "L6", "LUNCH", "A2 / L31", "F2 / L32", "D2 / L33", "TB2 / L34", "TG2 / L35", "L36"],
    # TUE
    ["B1 / L7", "G1 / L8", "E1 / L9", "TC1 / L10", "TAA1 / L11", "L12", "LUNCH", "B2 / L37", "G2 / L38", "E2 / L39", "TC2 / L40", "TAA2 / L41", "L42"],
    # WED
    ["C1 / L13", "A1 / L14", "F1 / L15", "TD1 / L16", "TBB1 / L17", "L18", "LUNCH", "C2 / L43", "A2 / L44", "F2 / L45", "TD2 / L46", "TBB2 / L47", "L48"],
    # THU
    ["D1 / L19", "B1 / L20", "G1 / L21", "TE1 / L22", "TCC1 / L23", "L24", "LUNCH", "D2 / L49", "B2 / L50", "G2 / L51", "TE2 / L52", "TCC2 / L53", "L54"],
    # FRI
    ["E1 / L25", "C1 / L26", "TA1 / L27", "TF1 / L28", "TDD1 / L29", "L30", "LUNCH", "E2 / L55", "C2 / L56", "TA2 / L57", "TF2 / L58", "TDD2 / L59", "L60"],
]
