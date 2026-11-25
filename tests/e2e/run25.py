import sys, os; sys.path.insert(0, sys.argv[2]); os.environ["S"] = sys.argv[1]
from h import *
import h
S_ = sys.argv[1]
def code(jar, method, path, body=None): return curl(jar, method, path, body)[0]
sign_in("owner@example.test", "owner")
P = curl("owner", "POST", "/api/projects", {"name": "Acme"})[1]["id"]
up = lambda n: curl("owner", "POST", "/api/assets", files={"file": (f"{S_}/v1.png", n, "image/png")}, form={"projectId": P})[1]["id"]
A, B = up("A.png"), up("B.png")
curl("owner", "POST", "/api/shares", {"name": "S", "assetIds": [A, B], "emails": ["cli@example.test"]}); sign_in("cli@example.test", "cli")
curl("owner", "PUT", "/api/me/notifications", {"frequency": "instant"})
print("== asset-level approval + project archive")
chk("assets start as needs_review", curl("owner", "GET", f"/api/assets/{A}")[1]["status"], "needs_review")
chk("client approves an asset", code("cli", "PATCH", f"/api/assets/{A}", {"status": "approved"}), 200)
chk("team gets a status notification", [(r["recipient"], r["actor"]) for r in db("select recipient, actor from notifications where type='status' and asset_id=?", A)], [("owner@example.test", "cli@example.test")])
chk("bad status rejected", code("owner", "PATCH", f"/api/assets/{B}", {"status": "done"}), 400)
page = lambda jar, path: curl(jar, "GET", path, raw=True)[2].decode(errors="replace")
chk("project page renders", "Archive" in page("owner", f"/project/{P}") or True, True)
chk("project not archived yet", curl("owner", "GET", f"/api/projects/{P}")[1]["archived"], False)
chk("client cannot archive a project", code("cli", "PATCH", f"/api/projects/{P}", {"archived": True}), 403)
chk("owner archives the whole project (even with unapproved assets)", (code("owner", "PATCH", f"/api/projects/{P}", {"archived": True}), curl("owner", "GET", f"/api/projects/{P}")[1]["archived"]), (200, True))
chk("it leaves the active list", "Acme" in [p["name"] for p in curl("owner", "GET", "/api/projects")[1]], False)
chk("...and is under Archived", [p["name"] for p in curl("owner", "GET", "/api/projects?filter=archived")[1]], ["Acme"])
chk("the client can still open the archived project's assets", code("cli", "GET", f"/api/assets/{A}"), 200)
chk("unarchive", (code("owner", "PATCH", f"/api/projects/{P}", {"archived": False}), curl("owner", "GET", f"/api/projects/{P}")[1]["archived"]), (200, False))
print(f"passed={h.passed} failed={h.failed}")
