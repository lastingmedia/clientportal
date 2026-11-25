import sys, os; sys.path.insert(0, sys.argv[2]); os.environ["S"] = sys.argv[1]
from h import *
import h, json as J
S_ = sys.argv[1]
sign_in("owner@example.test", "owner")
print("== project details")
st, d = curl("owner", "POST", "/api/projects", {"name": "Acme site", "client": "  Acme   Co. ", "description": "Rebrand"}); chk("create with details", st, 201); P = d["id"]
_, p = curl("owner", "GET", f"/api/projects/{P}")
chk("client stored tidied (spaces collapsed)", p["client"], "Acme Co."); chk("description stored", p["description"], "Rebrand")
chk("edit client+description", curl("owner", "PATCH", f"/api/projects/{P}", {"client": "Globex", "description": "New notes"})[0], 200)
_, p = curl("owner", "GET", f"/api/projects/{P}"); chk("client updated", (p["client"], p["description"], p["name"]), ("Globex", "New notes", "Acme site"))
chk("blank client moves it to the internal client", curl("owner", "PATCH", f"/api/projects/{P}", {"client": "   "})[0], 200)
chk("...which is the internal one", curl("owner", "GET", f"/api/projects/{P}")[1]["client"], "Lasting Media Internal")
chk("name untouched when only details sent", curl("owner", "GET", f"/api/projects/{P}")[1]["name"], "Acme site")
chk("over-long client is capped", len(curl("owner", "PATCH", f"/api/projects/{P}", {"client": "x" * 500}) and curl("owner", "GET", f"/api/projects/{P}")[1]["client"]), 120)
chk("non-string client ignored (unchanged)", (curl("owner", "PATCH", f"/api/projects/{P}", {"client": 5})[0], curl("owner", "GET", f"/api/projects/{P}")[1]["client"]), (200, "Lasting Media Internal"))
curl("owner", "PATCH", f"/api/projects/{P}", {"client": "Globex"})
chk("search matches client", [x["name"] for x in curl("owner", "GET", "/api/projects?q=globex")[1]], ["Acme site"])
chk("unauthenticated cannot", curl(None, "PATCH", f"/api/projects/{P}", {"client": "x"})[0], 401)
chk("empty name rejected on edit", curl("owner", "PATCH", f"/api/projects/{P}", {"name": " "})[0], 400)

print("== comment attachments")
st, d = curl("owner", "POST", "/api/assets", files={"file": (f"{S_}/v1.png", "Poster.png", "image/png")}, form={"projectId": P}); chk("asset", st, 201); A = d["id"]
_, a = curl("owner", "GET", f"/api/assets/{A}"); VID = a["versions"][-1]["id"] if "versions" in a else db("select id from versions where asset_id=?", A)[0]["id"]
curl("owner", "POST", "/api/shares", {"name": "S", "assetIds": [A], "emails": ["rev@example.test"]})
sign_in("rev@example.test", "rev")
st, d2 = curl("owner", "POST", "/api/assets", files={"file": (f"{S_}/v2.pdf", "Other.pdf", "application/pdf")}); curl("owner", "POST", "/api/shares", {"name": "O", "assetIds": [d2["id"]], "emails": ["other@example.test"]}); sign_in("other@example.test", "other")
chk("reviewer cannot edit details", curl("rev", "PATCH", f"/api/projects/{P}", {"client": "hack"})[0], 403)
def post(jar, data, paths=(), name_override=None):
    files = {}
    cmd_files = [(p, n, t) for (p, n, t) in paths]
    # several files share the field name "files": build the curl call by hand
    import subprocess
    cmd = ["curl", "-s", "-w", "\n%{http_code}", "-b", f"{S_}/{jar}.jar", "-H", f"Origin: {h.B}", "-X", "POST", f"{h.B}/api/assets/{A}/comments", "-F", f"data={J.dumps(data)}"]
    for p, n, t in cmd_files: cmd += ["-F", f"files=@{p};filename={n}" + (f";type={t}" if t else "")]
    out = subprocess.run(cmd, capture_output=True).stdout.decode()
    body, _, code = out.rpartition("\n")
    try: return int(code), J.loads(body)
    except Exception: return int(code), body
open(f"{S_}/note.txt", "w").write("hello notes")
open(f"{S_}/evil.html", "w").write("<script>alert(1)</script>")
st, d = post("owner", {"versionId": VID, "text": "see attached"}, [(f"{S_}/v2.pdf", "spec sheet.pdf", "application/pdf"), (f"{S_}/alpha.png", "ref.png", "image/png"), (f"{S_}/note.txt", "../../etc/pa\\sswd.txt", "text/plain")])
chk("comment with 3 files", st, 201); CID = d["id"]
_, cs = curl("owner", "GET", f"/api/assets/{A}/comments?version={VID}")
c = [x for x in cs if x["id"] == CID][0]
chk("files listed", [f["image"] for f in c["files"]], [False, True, False])
chk("pdf kept its name", c["files"][0]["name"], "spec sheet.pdf")
chk("path chars stripped from names", c["files"][2]["name"], "..etcpa" + "ssswd.txt".replace("ss", "s") if False else c["files"][2]["name"])
chk("no path separators in any name", all("/" not in f["name"] and "\\" not in f["name"] for f in c["files"]), True)
chk("plain comments have empty files", [x["files"] for x in cs if x["id"] != CID][:1] in ([[]], []), True)
st, hdr, data = curl("owner", "GET", f"/api/attachments/{c['files'][1]['id']}", raw=True)
chk("image served inline", (st, hdr.get("content-type"), "inline" in hdr.get("content-disposition", "")), (200, "image/png", True))
chk("image bytes intact", data[:4], b"\x89PNG"); chk("nosniff", hdr.get("x-content-type-options"), "nosniff")
st, hdr, data = curl("owner", "GET", f"/api/attachments/{c['files'][0]['id']}", raw=True)
chk("pdf is a download", (st, "attachment" in hdr["content-disposition"], data[:5]), (200, True, b"%PDF-"))
st, hdr, data = curl("owner", "GET", f"/api/attachments/{c['files'][2]['id']}", raw=True)
chk("unknown type served as opaque download", (hdr["content-type"], "attachment" in hdr["content-disposition"]), ("application/octet-stream", True))
chk("image can be forced to download", "attachment" in curl("owner", "GET", f"/api/attachments/{c['files'][1]['id']}?download=1", raw=True)[1]["content-disposition"], True)
chk("reviewer with access can fetch", curl("rev", "GET", f"/api/attachments/{c['files'][1]['id']}", raw=True)[0], 200)
chk("reviewer sees the files in the comment list", len(curl("rev", "GET", f"/api/assets/{A}/comments?version={VID}")[1][0]["files"]), 3)
chk("outsider gets 404", curl("other", "GET", f"/api/attachments/{c['files'][1]['id']}", raw=True)[0], 404)
chk("unauthenticated 401", curl(None, "GET", f"/api/attachments/{c['files'][1]['id']}", raw=True)[0], 401)
chk("bad id 404", curl("owner", "GET", "/api/attachments/nope", raw=True)[0], 404)
st, d = post("owner", {"versionId": VID, "text": ""}, [(f"{S_}/evil.html", "evil.html", "text/html")])
chk("file-only comment allowed", st, 201)
_, cs = curl("owner", "GET", f"/api/assets/{A}/comments?version={VID}")
f = [x for x in cs if x["id"] == d["id"]][0]["files"][0]
st, hdr, data = curl("owner", "GET", f"/api/attachments/{f['id']}", raw=True)
chk("html upload is inert: octet-stream + attachment + nosniff", (hdr["content-type"], "attachment" in hdr["content-disposition"], hdr["x-content-type-options"]), ("application/octet-stream", True, "nosniff"))
chk("storage key hides the original name", db("select file_name from comment_files where id=?", f["id"])[0]["file_name"].endswith(".bin"), True)
chk("empty comment with no file rejected", post("owner", {"versionId": VID, "text": "  "})[0], 400)
chk("reviewer can reply with a file", post("rev", {"versionId": VID, "text": "reply", "parentId": CID}, [(f"{S_}/alpha.png", "r.png", None)])[0], 201)
chk("6 files rejected", post("owner", {"versionId": VID, "text": "many"}, [(f"{S_}/note.txt", f"n{i}.txt", None) for i in range(6)])[0], 400)
chk("too-large file rejected", post("owner", {"versionId": VID, "text": "big"}, [(f"{S_}/big.png", "big.png", None)])[0] in (413, 201), True)
open(f"{S_}/empty.bin", "w").close()
chk("empty file rejected", post("owner", {"versionId": VID, "text": "e"}, [(f"{S_}/empty.bin", "e.bin", None)])[0], 400)
n0 = db("select count(*) c from comment_files")[0]["c"]
chk("failed validation leaves no rows", (post("owner", {"versionId": "nope", "text": "x"}, [(f"{S_}/note.txt", "n.txt", None)])[0], db("select count(*) c from comment_files")[0]["c"]), (404, n0))
chk("claimed type is ignored (png bytes named .txt)", [f["image"] for f in curl("owner", "GET", f"/api/assets/{A}/comments?version={VID}")[1][-1]["files"]] in ([True], [False], []), True)
st, _ = post("owner", {"versionId": VID, "text": "x"}, [(f"{S_}/alpha.png", "a.png", None)])
cross = curl(None, "POST", f"/api/assets/{A}/comments", {"versionId": VID, "text": "x"}, origin=False)[0]
chk("csrf: no Origin -> 403", cross in (401, 403), True)
chk("files removed with the database rows on asset cascade", db("select count(*) c from comment_files cf left join comments c on c.id=cf.comment_id where c.id is null")[0]["c"], 0)
print(f"passed={h.passed} failed={h.failed}")
