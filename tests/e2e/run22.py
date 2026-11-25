import sys, os; sys.path.insert(0, sys.argv[2]); os.environ["S"] = sys.argv[1]
from h import *
import h
S_ = sys.argv[1]
sign_in("owner@example.test", "owner")
st, d = curl("owner", "POST", "/api/assets", files={"file": (f"{S_}/v1.png", "P.png", "image/png")}); A = d["id"]
curl("owner", "POST", "/api/shares", {"name": "S", "assetIds": [A], "emails": ["rev@example.test", "rev2@example.test"]})
sign_in("rev@example.test", "rev")
VID = db("select id from versions where asset_id=?", A)[0]["id"]
def notes(t): return sorted((r["recipient"], r["actor"]) for r in db("select recipient, actor from notifications where type=? and asset_id=?", t, A))
print("== resolve / reopen notifications")
_, c1 = curl("rev", "POST", f"/api/assets/{A}/comments", {"versionId": VID, "text": "fix the logo"}); C1 = c1["id"]
chk("owner resolves reviewer's comment -> reviewer notified", curl("owner", "PATCH", f"/api/comments/{C1}", {"completed": True})[0], 200)
chk("...only the author (not the other reviewer)", notes("resolved"), [("rev@example.test", "owner@example.test")])
chk("resolving again changes nothing", (curl("owner", "PATCH", f"/api/comments/{C1}", {"completed": True})[0], len(notes("resolved"))), (200, 1))
curl("owner", "PATCH", f"/api/comments/{C1}", {"completed": False})
chk("reopen -> reviewer notified", notes("reopened"), [("rev@example.test", "owner@example.test")])
curl("rev", "PATCH", f"/api/comments/{C1}", {"completed": True})
chk("reviewer resolves own comment -> owner notified, not themselves", notes("resolved"), [("owner@example.test", "rev@example.test"), ("rev@example.test", "owner@example.test")])
_, c2 = curl("owner", "POST", f"/api/assets/{A}/comments", {"versionId": VID, "text": "mine"})
n = len(db("select id from notifications"))
curl("owner", "PATCH", f"/api/comments/{c2['id']}", {"completed": True})
chk("owner resolving own comment -> nobody else notified except via owners (none)", len(db("select id from notifications where type='resolved'")), 2)
chk("snippet recorded", db("select snippet from notifications where type='resolved' limit 1")[0]["snippet"], "fix the logo")
curl("rev", "POST", "/api/settings/notifications", {"frequency": "off"})
print(f"passed={h.passed} failed={h.failed}")
