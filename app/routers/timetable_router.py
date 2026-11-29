from fastapi import APIRouter, Depends
from app.schemas import TimetableUpdate
from app.database import fetch_one, fetch_all, execute_insert, execute_modify, get_db_context
from app.auth import get_current_user
from app.config import DAYS, TIME_SLOTS, TIME_RANGES, LUNCH_INDEX, SLOTS_PER_DAY, SLOT_CODES

router = APIRouter(prefix="/api/timetable", tags=["Timetable Management"])


@router.get("/my-slots")
def get_my_slots(current_user: dict = Depends(get_current_user)):
    user_id = current_user["id"]

    # Fetch active timetable (or create if missing)
    tt = fetch_one("SELECT * FROM timetables WHERE user_id = ? AND is_active = 1", (user_id,))
    if not tt:
        tt_id = execute_insert(
            "INSERT INTO timetables (user_id, semester, title, is_active) VALUES (?, 'Winter Semester 2026', 'My Academic Schedule', 1)",
            (user_id,)
        )
        with get_db_context() as conn:
            cursor = conn.cursor()
            default_slots = [
                (tt_id, d, t, 0, SLOT_CODES[d][t], None)
                for d in range(5) for t in range(SLOTS_PER_DAY)
            ]
            cursor.executemany(
                "INSERT INTO timetable_slots (timetable_id, day_of_week, time_index, is_busy, slot_code, course_name) VALUES (?, ?, ?, ?, ?, ?)",
                default_slots
            )
        tt = fetch_one("SELECT * FROM timetables WHERE id = ?", (tt_id,))

    # Fetch all saved slots
    slots = fetch_all(
        "SELECT id, day_of_week, time_index, is_busy, slot_code, course_name FROM timetable_slots WHERE timetable_id = ? ORDER BY day_of_week, time_index",
        (tt["id"],)
    )

    # Build 5 x SLOTS_PER_DAY matrix with defaults for any uninitialized slots
    grid = [[0 for _ in range(SLOTS_PER_DAY)] for _ in range(5)]
    slot_details = [
        [
            {
                "day_of_week": d,
                "time_index": t,
                "is_busy": 0,
                "slot_code": SLOT_CODES[d][t],
                "course_name": None,
            }
            for t in range(SLOTS_PER_DAY)
        ]
        for d in range(5)
    ]

    for s in slots:
        d = s["day_of_week"]
        t = s["time_index"]
        if 0 <= d < 5 and 0 <= t < SLOTS_PER_DAY:
            grid[d][t] = s["is_busy"]
            slot_details[d][t] = {
                "day_of_week": d,
                "time_index": t,
                "is_busy": s["is_busy"],
                "slot_code": s["slot_code"] or SLOT_CODES[d][t],
                "course_name": s["course_name"],
            }

    return {
        "timetable": tt,
        "days": DAYS,
        "time_slots": TIME_SLOTS,
        "time_ranges": TIME_RANGES,
        "lunch_index": LUNCH_INDEX,
        "matrix": grid,
        "slot_details": slot_details,
    }


@router.post("/update-slots")
def update_slots(payload: TimetableUpdate, current_user: dict = Depends(get_current_user)):
    user_id = current_user["id"]

    tt = fetch_one("SELECT * FROM timetables WHERE user_id = ? AND is_active = 1", (user_id,))
    if not tt:
        tt_id = execute_insert(
            "INSERT INTO timetables (user_id, semester, title, is_active) VALUES (?, ?, ?, 1)",
            (user_id, payload.semester, payload.title)
        )
        timetable_id = tt_id
    else:
        timetable_id = tt["id"]

    with get_db_context() as conn:
        cursor = conn.cursor()

        cursor.execute(
            "UPDATE timetables SET semester = ?, title = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
            (payload.semester, payload.title, timetable_id)
        )

        for slot in payload.slots:
            if not (0 <= slot.day_of_week < 5 and 0 <= slot.time_index < SLOTS_PER_DAY):
                continue
            cursor.execute(
                """
                INSERT INTO timetable_slots (timetable_id, day_of_week, time_index, is_busy, slot_code, course_name)
                VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT(timetable_id, day_of_week, time_index) DO UPDATE SET
                    is_busy = excluded.is_busy,
                    slot_code = excluded.slot_code,
                    course_name = excluded.course_name
                """,
                (
                    timetable_id,
                    slot.day_of_week,
                    slot.time_index,
                    slot.is_busy,
                    slot.slot_code or SLOT_CODES[slot.day_of_week][slot.time_index],
                    slot.course_name,
                )
            )

    return {"message": "Timetable slots saved successfully."}


@router.post("/clear-slots")
def clear_slots(current_user: dict = Depends(get_current_user)):
    user_id = current_user["id"]
    tt = fetch_one("SELECT id FROM timetables WHERE user_id = ? AND is_active = 1", (user_id,))
    if tt:
        execute_modify("UPDATE timetable_slots SET is_busy = 0, course_name = NULL WHERE timetable_id = ?", (tt["id"],))
    return {"message": "All slots cleared (marked free)."}
