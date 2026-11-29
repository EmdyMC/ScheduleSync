import sys
from pathlib import Path

# Add project root to path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from fastapi.testclient import TestClient
from app.main import app

client = TestClient(app)


def run_tests():
    # 1. Test Health Check
    r_health = client.get("/api/health")
    assert r_health.status_code == 200, f"Health status {r_health.status_code}: {r_health.text}"
    print("PASS: /api/health returns OK:", r_health.json())

    # 2. Test Root Page
    r_root = client.get("/")
    assert r_root.status_code == 200, f"Root status {r_root.status_code}"
    print("PASS: Root / renders 200 OK")

    # 3. Test Login
    r_login = client.post("/api/auth/login", json={"username_or_email": "michael", "password": "password123"})
    assert r_login.status_code == 200, f"Login status {r_login.status_code}: {r_login.text}"
    token = r_login.json()["access_token"]
    headers = {"Authorization": f"Bearer {token}"}
    print("PASS: Auth /api/auth/login returns token for Michael")

    # 4. Test Timetable Slots Retrieval (5x13 up to 7:25 PM)
    r_slots = client.get("/api/timetable/my-slots", headers=headers)
    assert r_slots.status_code == 200, f"Slots error: {r_slots.text}"
    slots_data = r_slots.json()
    assert len(slots_data["matrix"]) == 5 and len(slots_data["matrix"][0]) == 13
    assert slots_data["time_ranges"][-1] == "18:35 - 19:25"
    print("PASS: Timetable slots retrieved with 5x13 matrix extending to 19:25")

    # 5. Test Manual Slot Update on Evening Slot (index 12: 18:35 - 19:25)
    r_upd = client.post(
        "/api/timetable/update-slots",
        json={"slots": [{"day_of_week": 0, "time_index": 12, "is_busy": 1}]},
        headers=headers,
    )
    assert r_upd.status_code == 200, f"Update error: {r_upd.text}"
    r_upd_back = client.post(
        "/api/timetable/update-slots",
        json={"slots": [{"day_of_week": 0, "time_index": 12, "is_busy": 0}]},
        headers=headers,
    )
    assert r_upd_back.status_code == 200
    print("PASS: Manual slot update verified for evening 18:35-19:25 slot")

    # 6. Test Heatmap for Group 1 (5x13)
    r_heat = client.get("/api/groups/1/heatmap", headers=headers)
    assert r_heat.status_code == 200, f"Heatmap error: {r_heat.text}"
    data = r_heat.json()
    assert len(data["grid"]) == 5 and len(data["grid"][0]) == 13
    print(f"PASS: Heatmap 5x13 grid computed for {data['total_users']} members with {len(data['best_slots'])} free slots")

    # 7. Test Friends Listing
    r_friends = client.get("/api/friends", headers=headers)
    assert r_friends.status_code == 200, f"Friends error: {r_friends.text}"
    print(f"PASS: Friends API returned {len(r_friends.json()['friends'])} friends")

    # 8. Test Groups Listing
    r_groups = client.get("/api/groups", headers=headers)
    assert r_groups.status_code == 200, f"Groups error: {r_groups.text}"
    print(f"PASS: Groups API returned {len(r_groups.json()['groups'])} groups")

    # 9. Test Public Share Link
    r_share = client.get("/api/share/demo-team04")
    assert r_share.status_code == 200, f"Share error: {r_share.text}"
    print("PASS: Public share link /api/share/demo-team04 works!")

    print("\nALL BACKEND & API TESTS PASSED SUCCESSFULLY!")


if __name__ == "__main__":
    run_tests()
