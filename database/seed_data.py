import sys
import os
import json
from pathlib import Path

# Fix Windows console UTF-8 output
if sys.platform == "win32":
    try:
        sys.stdout.reconfigure(encoding="utf-8")
        sys.stderr.reconfigure(encoding="utf-8")
    except Exception:
        pass

# Add project root to sys.path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.database import init_db, get_db_context, fetch_one
from app.auth import hash_password
from app.config import SLOT_CODES, SLOTS_PER_DAY, LUNCH_INDEX, DATABASE_PATH

BASE_DIR = Path(__file__).resolve().parent.parent
TIMETABLES_JSON = BASE_DIR / "database" / "precomputed_timetables.json"

# Demo students (First names only, no surnames)
DEMO_USERS = [
    {
        "username": "michael",
        "email": "michael@vitstudent.ac.in",
        "password": "password123",
        "full_name": "Michael",
        "reg_no": "24BCE5259",
        "campus": "VIT Chennai",
        "avatar_color": "#2563eb"
    },
    {
        "username": "jack",
        "email": "jack@vitstudent.ac.in",
        "password": "password123",
        "full_name": "Jack",
        "reg_no": "21BCE1002",
        "campus": "VIT Chennai",
        "avatar_color": "#0ea5e9"
    },
    {
        "username": "elena",
        "email": "elena@vitstudent.ac.in",
        "password": "password123",
        "full_name": "Elena",
        "reg_no": "21BCE1003",
        "campus": "VIT Chennai",
        "avatar_color": "#ec4899"
    },
    {
        "username": "charis",
        "email": "charis@vitstudent.ac.in",
        "password": "password123",
        "full_name": "Charis",
        "reg_no": "21BCE1004",
        "campus": "VIT Chennai",
        "avatar_color": "#10b981"
    },
    {
        "username": "ritika",
        "email": "ritika@vitstudent.ac.in",
        "password": "password123",
        "full_name": "Ritika",
        "reg_no": "21BCE1005",
        "campus": "VIT Chennai",
        "avatar_color": "#8b5cf6"
    },
    {
        "username": "navaneeth",
        "email": "navaneeth@vitstudent.ac.in",
        "password": "password123",
        "full_name": "Navaneeth",
        "reg_no": "21BCE1006",
        "campus": "VIT Chennai",
        "avatar_color": "#f59e0b"
    },
    {
        "username": "sanjeev",
        "email": "sanjeev@vitstudent.ac.in",
        "password": "password123",
        "full_name": "Sanjeev",
        "reg_no": "21BCE1007",
        "campus": "VIT Chennai",
        "avatar_color": "#14b8a6"
    },
    {
        "username": "chaithanya",
        "email": "chaithanya@vitstudent.ac.in",
        "password": "password123",
        "full_name": "Chaithanya",
        "reg_no": "21BCE1008",
        "campus": "VIT Chennai",
        "avatar_color": "#ef4444"
    },
    {
        "username": "lakkshanth",
        "email": "lakkshanth@vitstudent.ac.in",
        "password": "password123",
        "full_name": "Lakkshanth",
        "reg_no": "21BCE1009",
        "campus": "VIT Chennai",
        "avatar_color": "#6366f1"
    }
]

def load_matrices():
    """Load pre-computed timetable matrices from JSON if present."""
    if os.path.exists(TIMETABLES_JSON):
        with open(TIMETABLES_JSON, "r") as f:
            return json.load(f)
    return {}

def seed_database(reset: bool = True):
    db_file = Path(DATABASE_PATH)
    if reset and db_file.exists():
        try:
            db_file.unlink()
        except Exception:
            pass

    init_db()

    if not reset:
        existing_user = fetch_one("SELECT id FROM users LIMIT 1;")
        if existing_user:
            return

    print("Seeding database with students and 5x13 timetables (8:00 AM - 7:25 PM)...")
    saved_matrices = load_matrices()
    user_id_map = {}

    with get_db_context() as conn:
        cursor = conn.cursor()

        for u in DEMO_USERS:
            pw_hash = hash_password(u["password"])
            cursor.execute(
                """
                INSERT INTO users (username, email, password_hash, full_name, reg_no, campus, avatar_color)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (u["username"], u["email"], pw_hash, u["full_name"], u["reg_no"], u["campus"], u["avatar_color"])
            )
            uid = cursor.lastrowid
            user_id_map[u["username"]] = uid

            cursor.execute(
                """
                INSERT INTO timetables (user_id, semester, title, is_active)
                VALUES (?, 'Winter Semester 2026', 'My Academic Schedule', 1)
                """,
                (uid,)
            )
            tt_id = cursor.lastrowid

            person_matrix = saved_matrices.get(u["full_name"])
            for d in range(5):
                for t in range(SLOTS_PER_DAY):
                    is_busy = person_matrix[d][t] if (person_matrix and d < len(person_matrix) and t < len(person_matrix[d])) else 0
                    code = SLOT_CODES[d][t]
                    cursor.execute(
                        """
                        INSERT INTO timetable_slots (timetable_id, day_of_week, time_index, is_busy, slot_code)
                        VALUES (?, ?, ?, ?, ?)
                        """,
                        (tt_id, d, t, is_busy, code)
                    )

        print(f"Seeded {len(DEMO_USERS)} users with 5x{SLOTS_PER_DAY} timetable matrices.")

        # 2. Seed Friendships
        m_id = user_id_map["michael"]
        friendships_to_add = [
            (m_id, user_id_map["jack"], "accepted"),
            (m_id, user_id_map["elena"], "accepted"),
            (m_id, user_id_map["charis"], "accepted"),
            (m_id, user_id_map["ritika"], "accepted"),
            (user_id_map["navaneeth"], m_id, "pending"),
            (m_id, user_id_map["sanjeev"], "pending"),
            (user_id_map["jack"], user_id_map["elena"], "accepted"),
            (user_id_map["jack"], user_id_map["chaithanya"], "accepted"),
            (m_id, user_id_map["lakkshanth"], "accepted")
        ]

        for s_id, r_id, status in friendships_to_add:
            cursor.execute(
                """
                INSERT OR IGNORE INTO friendships (sender_id, receiver_id, status)
                VALUES (?, ?, ?)
                """,
                (s_id, r_id, status)
            )
        print("✅ Seeded friendship social network relationships.")

        # 3. Seed Groups
        # Group 1: Core Study Group
        cursor.execute(
            """
            INSERT INTO groups (name, description, created_by, invite_code)
            VALUES ('Core Study Group', 'Collaborative timetable scheduler and project team', ?, 'STUDY4')
            """,
            (m_id,)
        )
        g1_id = cursor.lastrowid
        for member_name, role in [("michael", "admin"), ("jack", "member"), ("elena", "member"), ("charis", "member"), ("lakkshanth", "member")]:
            cursor.execute(
                "INSERT OR IGNORE INTO group_members (group_id, user_id, role) VALUES (?, ?, ?)",
                (g1_id, user_id_map[member_name], role)
            )

        # Group 2: VIT Hackathon Squad
        cursor.execute(
            """
            INSERT INTO groups (name, description, created_by, invite_code)
            VALUES ('VIT Hackathon Squad', 'Cross-branch competitive coding & hackathon group', ?, 'HACK26')
            """,
            (m_id,)
        )
        g2_id = cursor.lastrowid
        for member_name, role in [("michael", "admin"), ("ritika", "member"), ("navaneeth", "member"), ("sanjeev", "member"), ("chaithanya", "member")]:
            cursor.execute(
                "INSERT OR IGNORE INTO group_members (group_id, user_id, role) VALUES (?, ?, ?)",
                (g2_id, user_id_map[member_name], role)
            )

        print("Seeded groups with member rosters.")

        # 4. Seed a public Share Link
        cursor.execute(
            """
            INSERT INTO share_links (token, title, group_id, created_by)
            VALUES ('demo-team04', 'Core Study Group Availability Heatmap', 1, ?)
            """,
            (m_id,)
        )
        print("✅ Seeded demo share link (/share/demo-team04).")

    print("\n🎉 Database Seeding Complete! Real OCR timetable data is loaded.")

if __name__ == "__main__":
    seed_database()
