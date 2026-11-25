import sys, os; sys.path.insert(0, sys.argv[2]); os.environ["S"] = sys.argv[1]
from h import *
import h
S_ = sys.argv[1]
sign_in("owner@example.test", "owner")
print("== uploads must not un-archive other projects")
up = lambda **f: curl("owner", "POST", "/api/assets", files={"file": (f"{S_}/v1.png", "x.png", "image/png")}, form=f)
A0 = up()[1]["id"]                                         # lands in the catch-all project
D = db("select project_id p from assets where id=?", A0)[0]["p"]
P = curl("owner", "POST", "/api/projects", {"name": "New one"})[1]["id"]
chk("archive the catch-all project", curl("owner", "PATCH", f"/api/projects/{D}", {"archived": True})[0], 200)
archived = lambda pid: curl("owner", "GET", f"/api/projects/{pid}")[1]["archived"]
chk("upload into a specific project leaves it archived", (up(projectId=P)[0], archived(D)), (201, True))
A = up(projectId=P)[1]["id"]
chk("a new version leaves it archived", (curl("owner", "POST", "/api/assets", files={"file": (f"{S_}/v2.png", "x.png", "image/png")}, form={"assetId": A})[0], archived(D)), (201, True))
chk("creating a project leaves it archived", (curl("owner", "POST", "/api/projects", {"name": "Another"})[0], archived(D)), (201, True))
chk("it stays out of the active list", "Unsorted" in [p["name"] for p in curl("owner", "GET", "/api/projects")[1]] or D in [p["id"] for p in curl("owner", "GET", "/api/projects")[1]], False)
chk("an upload with no destination still brings it back", (up()[0], archived(D)), (201, False))
print(f"passed={h.passed} failed={h.failed}")
