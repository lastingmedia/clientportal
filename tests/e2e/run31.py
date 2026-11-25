import sys, os; sys.path.insert(0, sys.argv[2]); os.environ["S"] = sys.argv[1]
from h import *
import h
S_ = sys.argv[1]
sign_in("owner@example.test", "owner")
P = curl("owner", "POST", "/api/projects", {"name": "Draw"})[1]["id"]
A = curl("owner", "POST", "/api/assets", files={"file": (f"{S_}/v1.png", "I.png", "image/png")}, form={"projectId": P})[1]["id"]
PD = curl("owner", "POST", "/api/assets", files={"file": (f"{S_}/v1.pdf", "D.pdf", "application/pdf")}, form={"projectId": P})
D = PD[1]["id"]
V = db("select id from versions where asset_id=?", A)[0]["id"]; VD = db("select id from versions where asset_id=?", D)[0]["id"]
post = lambda body, v=V, a=A: curl("owner", "POST", f"/api/assets/{a}/comments", {"versionId": v, "text": "t", **body})
print("== arrows and freehand drawings")
st, d = post({"shape": "arrow", "path": [[0.1, 0.2], [0.6, 0.7]]}); chk("arrow accepted", st, 201); AR = d["id"]
st, d = post({"shape": "draw", "path": [[0.1, 0.1], [0.2, 0.15], [0.3, 0.1], [0.4, 0.3]]}); chk("freehand accepted", st, 201); DR = d["id"]
cs = {c["id"]: c for c in curl("owner", "GET", f"/api/assets/{A}/comments?version={V}")[1]}
chk("arrow comes back as a path with an anchor at its start", (cs[AR]["shape"], cs[AR]["path"], cs[AR]["x"], cs[AR]["y"], cs[AR]["w"]), ("arrow", [[0.1, 0.2], [0.6, 0.7]], 0.1, 0.2, None))
chk("freehand keeps its points", len(cs[DR]["path"]), 4)
chk("a client-supplied anchor can't disagree with the path", (lambda r: (r[0], db("select x,y from comments where id=?", r[1]["id"])[0]))(post({"shape": "arrow", "path": [[0.5, 0.5], [0.9, 0.9]], "x": 0.0, "y": 0.0})), (201, {"x": 0.5, "y": 0.5}))
chk("unknown shape", post({"shape": "star", "path": [[0, 0], [1, 1]]})[0], 400)
chk("arrow needs exactly two points", post({"shape": "arrow", "path": [[0, 0], [0.5, 0.5], [1, 1]]})[0], 400)
chk("points must be inside the picture", post({"shape": "draw", "path": [[0, 0], [1.5, 0.2]]})[0], 400)
chk("path must be a list of pairs", post({"shape": "draw", "path": [[0, 0], "x"]})[0], 400)
chk("301 points is too many", post({"shape": "draw", "path": [[i / 400, 0.5] for i in range(301)]})[0], 400)
chk("300 points is fine", post({"shape": "draw", "path": [[i / 400, 0.5] for i in range(300)]})[0], 201)
chk("one point is not a drawing", post({"shape": "draw", "path": [[0.1, 0.1]]})[0], 400)
chk("missing path", post({"shape": "arrow"})[0], 400)
st, d = post({"shape": "arrow", "path": [[0, 0], [1, 1]]}, ); parent = d["id"]
st, d = curl("owner", "POST", f"/api/assets/{A}/comments", {"versionId": V, "text": "reply", "parentId": parent, "shape": "arrow", "path": [[0, 0], [1, 1]]})
chk("replies never carry shapes", (st, db("select shape, path from comments where id=?", d["id"])[0]), (201, {"shape": None, "path": None}))
chk("a drawing on a PDF needs a page", post({"shape": "arrow", "path": [[0.1, 0.1], [0.5, 0.5]]}, VD, D)[0], 400)
chk("...with a page it works", post({"shape": "arrow", "path": [[0.1, 0.1], [0.5, 0.5]], "page": 1}, VD, D)[0], 201)
chk("pins and boxes still work", (post({"x": 0.2, "y": 0.2})[0], post({"x": 0.2, "y": 0.2, "w": 0.3, "h": 0.2})[0]), (201, 201))
t = curl("owner", "GET", f"/api/assets/{A}/feedback?format=csv", raw=True)[2].decode("utf-8-sig")
chk("export names the shape types", ("arrow" in t, "drawing" in t), (True, True))
st, hdr, data = curl("owner", "GET", f"/api/assets/{A}/feedback?format=pdf", raw=True); chk("pdf export still works with shapes", (st, data[:5]), (200, b"%PDF-"))
print(f"passed={h.passed} failed={h.failed}")
