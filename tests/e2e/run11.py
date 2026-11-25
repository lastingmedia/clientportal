import sys; sys.path.insert(0, sys.argv[2])
from h import *
os.environ.setdefault("S", sys.argv[1])
for u in ["owner"]: sign_in(f"{u}@example.test", u)
print("== setup")
A = {}
def mk(key, path, name):
    st, d = upload("owner", f"{S}/{path}", name); assert st == 201, (name, st, d); A[key] = d["id"]; return d
mk("alpha", "v1.png", "Alpha logo.png")
mk("beta", "v1.pdf", "Beta brochure.pdf")
mk("gamma", "alpha.png", "Gamma banner.png")
mk("pct", "v2.png", "100%_done.png")
mk("quote", "v1.png", "o'brien \"quote\".png")
mk("delta", "big.png", "Delta poster.png")
mk("html", "v1.png", "<b>x</b>.png")
curl("owner", "PATCH", f"/api/assets/{A['alpha']}", {"status": "approved"})
curl("owner", "PATCH", f"/api/assets/{A['beta']}", {"status": "changes_requested"})
curl("owner", "PATCH", f"/api/assets/{A['delta']}", {"status": "approved"})
curl("owner", "POST", "/api/shares", {"name": "SA", "assetIds": [A["alpha"], A["beta"]], "emails": ["r1@example.test", "r2@example.test"]})
curl("owner", "POST", "/api/shares", {"name": "SB", "assetIds": [A["gamma"]], "emails": ["r2@example.test"]})
curl("owner", "POST", "/api/shares", {"name": "SC", "assetIds": [A["delta"]], "emails": ["r3@example.test"]})
for u in ["r1", "r2", "r3"]: sign_in(f"{u}@example.test", u)
def ver(key, n=0): return curl("owner", "GET", f"/api/assets/{A[key]}")[1]["versions"][n]
# comments: alpha has 1 open + 1 resolved; beta has a comment on v1 but then gets a v2 (open counts the LATEST version only)
va = ver("alpha")["id"]
c1 = curl("owner", "POST", f"/api/assets/{A['alpha']}/comments", {"versionId": va, "text": "open one"})[1]["id"]
c2 = curl("owner", "POST", f"/api/assets/{A['alpha']}/comments", {"versionId": va, "text": "resolved one"})[1]["id"]
curl("owner", "PATCH", f"/api/comments/{c2}", {"completed": True})
curl("owner", "POST", f"/api/assets/{A['beta']}/comments", {"versionId": ver("beta")["id"], "text": "old v1 note", "page": 1})
st, d = upload("owner", f"{S}/v2.pdf", "Beta brochure.pdf", asset=A["beta"]); chk("beta v2 PDF uploaded", st, 201, d)

print("== thumbnails for images (made at upload)")
L = listing("owner")[1]; by = {i["name"]: i for i in L["items"]}
chk("image upload produced a thumbnail", bool(by["Alpha logo.png"]["thumb"]), True)
chk("thumbnail name follows the pattern", bool(re.fullmatch(r"[0-9a-f-]{36}\.thumb\.webp", by["Alpha logo.png"]["thumb"] or "")), True)
st, hdr, data = curl("owner", "GET", f"/api/files/{by['Delta poster.png']['thumb']}", raw=True)
chk("thumb served as image/webp", (st, hdr.get("content-type")), (200, "image/webp"))
chk("served with nosniff", hdr.get("x-content-type-options"), "nosniff")
open(f"{S}/t_delta.webp", "wb").write(data); m = meta(f"{S}/t_delta.webp")
chk("4000x3000 original shrunk to fit 480 (aspect kept)", (m["w"], m["h"], m["f"]), (480, 360, "webp"))
orig = os.path.getsize(f"{S}/big.png")
chk("thumbnail is far smaller than the original", len(data) < orig / 20, True, f"{len(data)} vs {orig}")
st, hdr, data = curl("owner", "GET", f"/api/files/{by['Gamma banner.png']['thumb']}", raw=True)
open(f"{S}/t_gamma.webp", "wb").write(data); m = meta(f"{S}/t_gamma.webp")
chk("300x600 alpha PNG keeps portrait aspect, within 480", (m["w"], m["h"], m["a"]), (240, 480, True))
st, d = upload("owner", f"{S}/junk.png", "Junk image.png"); chk("valid PNG signature but undecodable body: upload still succeeds", st, 201, d)
chk("...and simply has no thumbnail yet", {i["name"]: i for i in listing("owner")[1]["items"]}["Junk image.png"]["thumb"], None)
A["junk"] = d["id"]

print("== PDFs wait for a browser-rendered thumbnail")
chk("PDF has no thumbnail at upload", by["Beta brochure.pdf"]["thumb"], None)
chk("pending list includes the PDF versions", len(db("select id from versions where mime='application/pdf' and thumb is null")), 2)

print("== thumbnail route: authz and validation")
v1 = ver("beta", 0); 
post = lambda jar, **kw: curl(jar, "POST", f"/api/assets/{A['beta']}/thumbnail", **kw)
chk("unauthenticated -> 401", post(None, form={"version": "1"}, files={"file": (f"{S}/thumb.jpg", "t.jpg", "image/jpeg")})[0], 401)
chk("reviewer -> 403", post("r1", form={"version": "1"}, files={"file": (f"{S}/thumb.jpg", "t.jpg", "image/jpeg")})[0], 403)
chk("owner without Origin -> 403", post("owner", origin=False, form={"version": "1"}, files={"file": (f"{S}/thumb.jpg", "t.jpg", "image/jpeg")})[0], 403)
chk("image version -> 400 (generated automatically)", curl("owner", "POST", f"/api/assets/{A['alpha']}/thumbnail", form={"version": "1"}, files={"file": (f"{S}/thumb.jpg", "t.jpg", "image/jpeg")})[0], 400)
chk("unknown version -> 404", post("owner", form={"version": "9"}, files={"file": (f"{S}/thumb.jpg", "t.jpg", "image/jpeg")})[0], 404)
chk("non-numeric version -> 400", post("owner", form={"version": "abc"}, files={"file": (f"{S}/thumb.jpg", "t.jpg", "image/jpeg")})[0], 400)
chk("garbage bytes -> 400", post("owner", form={"version": "1"}, files={"file": (f"{S}/notapdf.pdf", "t.jpg", "image/jpeg")})[0], 400)
chk("3 MB upload -> 413", post("owner", form={"version": "1"}, files={"file": (f"{S}/huge.jpg", "t.jpg", "image/jpeg")})[0], 413)
chk("missing file -> 400", post("owner", form={"version": "1"})[0], 400)
chk("another asset's id can't attach to this one's version", curl("owner", "POST", f"/api/assets/{A['gamma']}/thumbnail", form={"version": "2"}, files={"file": (f"{S}/thumb.jpg", "t.jpg", "image/jpeg")})[0], 404)
chk("none of the rejected attempts stored anything", len(db("select thumb from versions where mime='application/pdf' and thumb is not null")), 0)
st, d = post("owner", form={"version": "1"}, files={"file": (f"{S}/thumb.jpg", "t.jpg", "image/jpeg")}); chk("valid JPEG attached to PDF v1", st, 200, d)
row = db("select thumb from versions where asset_id=? and number=1", A["beta"])[0]["thumb"]
chk("stored as our own WebP", bool(re.fullmatch(r"[0-9a-f-]{36}\.thumb\.webp", row or "")), True)
st, hdr, data = curl("owner", "GET", f"/api/files/{row}", raw=True); open(f"{S}/t_beta.webp", "wb").write(data)
chk("re-encoded: WebP, 400x300", tuple(meta(f"{S}/t_beta.webp")[k] for k in ("f", "w", "h")), ("webp", 400, 300))
st, d = post("owner", form={"version": "1"}, files={"file": (f"{S}/big.png", "t.png", "image/png")}); chk("replace with a larger PNG", st, 200, d)
row2 = db("select thumb from versions where asset_id=? and number=1", A["beta"])[0]["thumb"]
chk("new thumbnail name", row2 != row, True)
chk("old thumbnail file deleted from disk", os.path.exists(f"{D}/data/uploads/{row}"), False)
chk("old thumbnail name now 404", curl("owner", "GET", f"/api/files/{row}")[0], 404)
st, d = post("owner", form={"version": "2", "failed": "1"}); chk("'render failed' marker accepted", st, 200, d)
chk("marker stored as empty string (not retried)", db("select thumb from versions where asset_id=? and number=2", A["beta"])[0]["thumb"], "")
chk("marker can't overwrite a real thumbnail", (post("owner", form={"version": "1", "failed": "1"})[0], db("select thumb from versions where asset_id=? and number=1", A["beta"])[0]["thumb"] == row2), (200, True))
chk("failed PDF shows no thumbnail in listing", {i["name"]: i for i in listing("owner")[1]["items"]}["Beta brochure.pdf"]["thumb"], None, "latest version is v2 (marked failed)")
chk("no PDF versions left pending", len(db("select id from versions where mime='application/pdf' and thumb is null")), 0)

print("== thumbnail access follows the asset")
ta = by["Alpha logo.png"]["thumb"]; td = by["Delta poster.png"]["thumb"]
chk("unauthenticated -> 401", curl(None, "GET", f"/api/files/{ta}")[0], 401)
chk("reviewer on that asset -> 200", curl("r1", "GET", f"/api/files/{ta}")[0], 200)
chk("reviewer NOT on that asset -> 404", curl("r1", "GET", f"/api/files/{td}")[0], 404)
chk("other reviewer on Delta -> 200", curl("r3", "GET", f"/api/files/{td}")[0], 200)
chk("traversal in thumb name -> 404", curl("owner", "GET", "/api/files/..%2F..%2Fpackage.json")[0], 404)
chk("fake thumb name -> 404", curl("owner", "GET", f"/api/files/{'0'*8}-0000-0000-0000-{'0'*12}.thumb.webp")[0], 404)
chk("original of an image is not reachable under a .thumb name", curl("owner", "GET", f"/api/files/{ver('alpha')['file_name'].replace('.png', '.thumb.webp')}")[0], 404)
sc = curl("owner", "GET", "/api/shares?asset=" + A["delta"])[1][0]["id"]
curl("owner", "PATCH", "/api/shares/" + sc, {"enabled": False})
chk("disabling the share hides the thumbnail from the reviewer", curl("r3", "GET", "/api/files/" + td)[0], 404)

print("== backfill")
db("update versions set thumb=NULL where asset_id in (?,?)", A["alpha"], A["gamma"])
chk("reviewer cannot run backfill", curl("r1", "POST", "/api/thumbs/backfill")[0], 403)
chk("backfill without Origin blocked", curl("owner", "POST", "/api/thumbs/backfill", origin=False)[0], 403)
st, d = curl("owner", "POST", "/api/thumbs/backfill"); print("   run 1:", d)
chk("backfilled the two cleared images", d["made"], 2)
chk("the undecodable PNG failed once and was marked", (d["failed"], db("select thumb from versions where asset_id=?", A["junk"])[0]["thumb"]), (1, ""))
chk("nothing remaining", d["remaining"], 0)
st, d = curl("owner", "POST", "/api/thumbs/backfill"); chk("second run does nothing (no retry of the broken file)", (d["made"], d["failed"], d["remaining"]), (0, 0, 0))
chk("regenerated thumbs are real", bool(by2 := {i["name"]: i for i in listing("owner")[1]["items"]}["Alpha logo.png"]["thumb"]), True)
import h
print(f"passed={h.passed} failed={h.failed}")
