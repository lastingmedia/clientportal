import sys, os; sys.path.insert(0, sys.argv[2]); os.environ["S"] = sys.argv[1]
from h import *
import h, json as J, re, subprocess as sp, hashlib
S_ = sys.argv[1]
def code(jar, method, path, body=None): return curl(jar, method, path, body)[0]
def accept(link, jar):
    sp.run(["curl", "-s", "-o", "/dev/null", "-c", f"{S_}/{jar}.jar", "-X", "POST", h.B + "/api/auth/verify", "-H", f"Origin: {h.B}", "-H", "Content-Type: application/json", "--data-binary", J.dumps({"token": re.search(r"token=([^&\s]+)", link).group(1), "password": PW})])
sign_in("owner@example.test", "owner")
# a stand-in for an MP4: a real "ftyp" header followed by 12 MB of filler (the server judges the first bytes)
def make(path, size, head=b"\x00\x00\x00\x18ftypmp42\x00\x00\x00\x00mp42isom"):
    with open(path, "wb") as f:
        f.write(head); f.write(os.urandom(size - len(head)))
VID = f"{S_}/clip.mp4"; make(VID, 12 * 1024 * 1024 + 123)
BAD = f"{S_}/fake.mp4"; make(BAD, 300000, head=b"MZ this is not a video at all")
def put(jar, uid, offset, data):
    p = f"{S_}/_chunk"; open(p, "wb").write(data)
    r = sp.run(["curl", "-s", "-w", "\n%{http_code}", "-b", f"{S_}/{jar}.jar", "-X", "PUT", f"{h.B}/api/uploads/{uid}?offset={offset}", "-H", f"Origin: {h.B}", "-H", "Content-Type: application/octet-stream", "--data-binary", f"@{p}"], capture_output=True).stdout.decode()
    body, _, st = r.rpartition("\n"); 
    try: return int(st), J.loads(body)
    except Exception: return int(st), body
def send(jar, path, **to):
    data = open(path, "rb").read()
    st, d = curl(jar, "POST", "/api/uploads", {"name": os.path.basename(path), "size": len(data), **to})
    if st != 201: return st, d, None
    chunk = d["chunk"]
    for off in range(0, len(data), chunk):
        s2, r = put(jar, d["id"], off, data[off:off + chunk])
        if s2 != 200: return s2, r, d["id"]
    return 201, d, d["id"]

print("== chunked video upload")
PID = curl("owner", "POST", "/api/projects", {"name": "Films"})[1]["id"]
chk("anonymous cannot start an upload", code(None, "POST", "/api/uploads", {"name": "a.mp4", "size": 10}), 401)
chk("oversized claim refused up front", code("owner", "POST", "/api/uploads", {"name": "a.mp4", "size": 5 * 1024 ** 4}), 413)
chk("bad init refused", code("owner", "POST", "/api/uploads", {"name": "", "size": 0}), 400)
st, d = curl("owner", "POST", "/api/uploads", {"name": "clip.mp4", "size": 20, "projectId": PID}); U = d["id"]
chk("pieces must arrive in order", put("owner", U, 5, b"x" * 5)[0], 409)
chk("a piece past the declared size refused", put("owner", U, 0, b"x" * 25)[0], 400)
chk("incomplete upload cannot be finished", code("owner", "POST", f"/api/uploads/{U}", {}), 409)
curl("owner", "DELETE", f"/api/uploads/{U}")
chk("a cancelled upload is gone", put("owner", U, 0, b"x" * 5)[0], 404)

st, d, u = send("owner", VID, projectId=PID)
chk("12 MB sent in pieces", st, 201)
st, r = curl("owner", "POST", f"/api/uploads/{u}", {"duration": 83.4}); chk("finished: a video asset", (st, r.get("kind"), r.get("version")), (201, "video", 1)); A = r["id"]
a = curl("owner", "GET", f"/api/assets/{A}")[1]
v = a["versions"][0]; chk("stored as mp4 with its size", (v["mime"], v["size"]), ("video/mp4", os.path.getsize(VID)))
chk("duration recorded", db("select duration from versions where asset_id=?", A), [{"duration": 83.4}])
chk("scratch file is gone", [f for f in os.listdir(f"{S_}/data-reg/tmp-uploads")], [] if os.path.isdir(f"{S_}/data-reg/tmp-uploads") else [])
st, d, u = send("owner", BAD, projectId=PID)
chk("not a video: refused at the end", code("owner", "POST", f"/api/uploads/{u}", {}), 415)
chk("...and nothing was kept", db("select count(*) n from uploads"), [{"n": 0}])
st, d, u = send("owner", VID, projectId="nope"); chk("unknown project refused", code("owner", "POST", f"/api/uploads/{u}", {}), 404)
chk("a new asset is listed", len([i for i in curl("owner", "GET", "/api/assets")[1]["items"] if i["mime"] == "video/mp4"]), 1)

print("== streaming with byte ranges")
fn = v["file_name"]
st, hd, data = curl("owner", "GET", f"/api/files/{fn}", raw=True)
chk("whole file, with length and range support", (st, hd.get("content-type"), hd.get("accept-ranges"), int(hd.get("content-length")), hashlib.md5(data).hexdigest()), (200, "video/mp4", "bytes", os.path.getsize(VID), hashlib.md5(open(VID, "rb").read()).hexdigest()))
def rng(hdr):
    r = sp.run(["curl", "-s", "-D", "-", "-o", f"{S_}/_r", "-b", f"{S_}/owner.jar", "-H", f"Range: {hdr}", f"{h.B}/api/files/{fn}"], capture_output=True).stdout.decode()
    return int(r.split()[1]), re.search(r"(?i)content-range: (.*)", r).group(1).strip() if re.search(r"(?i)content-range", r) else None, open(f"{S_}/_r", "rb").read()
src_ = open(VID, "rb").read()
st, cr, b = rng("bytes=100-199"); chk("a middle slice", (st, cr, b == src_[100:200]), (206, f"bytes 100-199/{len(src_)}", True))
st, cr, b = rng("bytes=-50"); chk("the tail", (st, b == src_[-50:]), (206, True))
st, cr, b = rng(f"bytes={len(src_) - 10}-"); chk("open-ended", (st, b == src_[-10:]), (206, True))
st, cr, b = rng(f"bytes={len(src_) + 5}-"); chk("beyond the end", st, 416)
chk("anonymous cannot stream", code(None, "GET", f"/api/files/{fn}"), 401)
curl("owner", "POST", "/api/people", {"email": "cat@example.test", "role": "client"})
sign_in("cat@example.test", "cat")
chk("a client with no access sees nothing", code("cat", "GET", f"/api/files/{fn}"), 404)

print("== poster, comments at a moment")
chk("poster accepted for a video", curl("owner", "POST", f"/api/assets/{A}/thumbnail", form={"version": 1}, files={"file": (f"{S_}/v1.png", "p.jpg", "image/jpeg")})[0], 200)
chk("...and shows as the asset's thumbnail", bool(curl("owner", "GET", "/api/assets")[1]["items"][0]["thumb"]), True)
V = v["id"]
c = lambda body, jar="owner": curl(jar, "POST", f"/api/assets/{A}/comments", {"versionId": V, **body})
st, d = c({"text": "logo too small here", "ts": 12.345, "x": 0.4, "y": 0.5}); chk("comment at a moment, with a pin", st, 201); C1 = d["id"]
chk("a timecode alone is fine", c({"text": "audio dips", "ts": 40})[0], 201)
chk("negative refused", c({"text": "x", "ts": -1})[0], 400)
chk("past the end refused", c({"text": "x", "ts": 500})[0], 400)
chk("not a number refused", c({"text": "x", "ts": "12"})[0], 400)
chk("page is for PDFs only", c({"text": "x", "page": 1})[0], 400)
chk("a reply carries no timecode", c({"text": "agreed", "parentId": C1, "ts": 3})[0], 201)
got = curl("owner", "GET", f"/api/assets/{A}/comments?version={V}")[1]
chk("timecodes come back", [(x["ts"], x["x"]) for x in got if not x["parent_id"]], [(12.345, 0.4), (40, None)])
chk("replies have none", [x["ts"] for x in got if x["parent_id"]], [None])
st, hd, body = curl("owner", "GET", f"/api/assets/{A}/feedback?format=csv", raw=True)
chk("CSV gains a Timecode column", ("Timecode" in body.decode("utf-8-sig").split("\r\n")[0], "0:12" in body.decode()), (True, True))
IMG = curl("owner", "POST", "/api/assets", files={"file": (f"{S_}/v1.png", "pic.png", "image/png")}, form={"projectId": PID})[1]["id"]
iv = curl("owner", "GET", f"/api/assets/{IMG}")[1]["versions"][0]["id"]
chk("timecode on an image refused", curl("owner", "POST", f"/api/assets/{IMG}/comments", {"versionId": iv, "text": "x", "ts": 3})[0], 400)

print("== versions, downloads, zip")
st, d, u = send("owner", VID, assetId=A); chk("new version of a video", (st, code("owner", "POST", f"/api/uploads/{u}", {"duration": 90})), (201, 201))
chk("two versions", len(curl("owner", "GET", f"/api/assets/{A}")[1]["versions"]), 2)
st, d, u = send("owner", VID, assetId=IMG); chk("a video cannot become a version of an image", code("owner", "POST", f"/api/uploads/{u}", {}), 400)
r = curl("owner", "POST", "/api/assets", files={"file": (f"{S_}/v1.png", "pic2.png", "image/png")}, form={"assetId": A})
chk("an image cannot become a version of a video", (r[0], r[1]["error"]), (400, "New versions of a video must be videos"))
st, hd, data = curl("owner", "GET", f"/api/assets/{A}/download?version=1", raw=True)
chk("original downloads intact (streamed)", (st, hashlib.md5(data).hexdigest()), (200, hashlib.md5(src_).hexdigest()))
st, hd, data = curl("owner", "GET", f"/api/download/zip?project={PID}", raw=True)
chk("zip of the project holds the latest video and the picture", (st, data[:2], data.count(b".mp4") >= 1, b"pic.png" in data), (200, b"PK", True, True))
chk("zip is complete (size covers the video)", len(data) > os.path.getsize(VID), True)
sp.run(["unzip", "-t", "-q", "-"], input=data, capture_output=True)
open(f"{S_}/_z.zip", "wb").write(data); t = sp.run(["unzip", "-t", f"{S_}/_z.zip"], capture_output=True, text=True).stdout
chk("zip passes an integrity test", "No errors detected" in t, True)
print(f"passed={h.passed} failed={h.failed}")
