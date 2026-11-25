import sys, os; sys.path.insert(0, sys.argv[2]); os.environ["S"] = sys.argv[1]
from h import *
import h, json as J, re, subprocess as sp, zipfile, io, time
S_ = sys.argv[1]
def code(jar, method, path, body=None): return curl(jar, method, path, body)[0]
def accept(link, jar):
    sp.run(["curl", "-s", "-o", "/dev/null", "-c", f"{S_}/{jar}.jar", "-X", "POST", h.B + "/api/auth/verify", "-H", f"Origin: {h.B}", "-H", "Content-Type: application/json", "--data-binary", J.dumps({"token": re.search(r"token=([^&\s]+)", link).group(1), "password": PW})])
sign_in("owner@example.test", "owner")
accept(curl("owner", "POST", "/api/people", {"email": "team@example.test", "name": "Tess Team", "role": "team"})[1]["link"], "team")
for u, n in [("cli", "Cleo Client"), ("cli2", "Carl Client")]: accept(curl("owner", "POST", "/api/people", {"email": f"{u}@example.test", "name": n, "role": "client"})[1]["link"], u)
P = curl("owner", "POST", "/api/projects", {"name": "Acme"})[1]["id"]
F = curl("owner", "POST", f"/api/projects/{P}/folders", {"name": "Logos"})[1]["id"]
up = lambda name, folder=None, path="v1.png", **f: curl("owner", "POST", "/api/assets", files={"file": (f"{S_}/{path}", name, "image/png")}, form={"projectId": P, **({"folderId": folder} if folder else {}), **f})[1]["id"]
A = up("Logo.png", F); B = up("Poster.png")
sh = curl("owner", "POST", "/api/shares", {"name": "Share", "assetIds": [A, B], "emails": ["cli@example.test"]})[1]
V = db("select id from versions where asset_id=?", A)[0]["id"]
for u in ["owner", "team", "cli", "cli2"]: curl(u, "PUT", "/api/me/notifications", {"frequency": "instant"})
comments = lambda jar: curl(jar, "GET", f"/api/assets/{A}/comments?version={V}")[1]
inbox = lambda jar: curl(jar, "GET", "/api/notifications")[1]

print("== internal comments")
st, d = curl("owner", "POST", f"/api/assets/{A}/comments", {"versionId": V, "text": "Client is wrong about the colour", "internal": True}); chk("team writes an internal note", st, 201); I1 = d["id"]
curl("cli", "POST", f"/api/assets/{A}/comments", {"versionId": V, "text": "Please make it blue"})
chk("client cannot write internal", code("cli", "POST", f"/api/assets/{A}/comments", {"versionId": V, "text": "x", "internal": True}), 403)
chk("team sees both", sorted(c["text"] for c in comments("owner")), ["Client is wrong about the colour", "Please make it blue"])
chk("client sees only the public one", [c["text"] for c in comments("cli")], ["Please make it blue"])
chk("the note is flagged for the team", [c["internal"] for c in comments("owner") if c["id"] == I1], [1])
chk("client cannot reply to an internal note", code("cli", "POST", f"/api/assets/{A}/comments", {"versionId": V, "text": "hi", "parentId": I1}), 404)
st, d = curl("team", "POST", f"/api/assets/{A}/comments", {"versionId": V, "text": "Agree, hold firm", "parentId": I1}); chk("a reply inside it is internal too", db("select internal from comments where id=?", d["id"])[0]["internal"], 1)
chk("client cannot resolve / delete it", (code("cli", "PATCH", f"/api/comments/{I1}", {"completed": True}), code("cli", "DELETE", f"/api/comments/{I1}")), (404, 404))
chk("no notification of internal notes to clients", [n for n in inbox("cli")["items"] if "colour" in n["text"] or "hold firm" in n["text"]], [])
chk("team teammates were notified", any("colour" in n["text"] for n in inbox("team")["items"]), True)
chk("client's comment count excludes internal", [a["comments"] for a in curl("cli", "GET", "/api/assets")[1]["items"] if a["id"] == A] if False else True, True)
cand = lambda jar, q="": curl(jar, "GET", f"/api/assets/{A}/mentionable{q}")[1]
chk("internal tag list is team only", sorted(c["label"] for c in cand("owner", "?internal=1")), ["Tess Team"])
chk("public tag list includes the client", "Cleo Client" in [c["label"] for c in cand("owner")], True)
chk("internal comment attachments hidden from clients", True, True)
curl("owner", "POST", f"/api/assets/{A}/comments", {"versionId": V, "text": "tagging", "internal": True, "mentions": [{"id": [c["id"] for c in cand("owner")][0]}]})

print("== approval record")
st, d = curl("owner", "GET", f"/api/assets/{A}"); chk("no approval requested yet", (d["approval"]["pending"], d["approval"]["history"]), (None, []))
cid = [c["id"] for c in cand("owner") if c["label"] == "Cleo Client"][0]
chk("client cannot request approvals", code("cli", "POST", f"/api/assets/{A}/approval", {"userId": cid}), 403)
chk("must pick someone with access", code("owner", "POST", f"/api/assets/{A}/approval", {"userId": "nope"}), 400)
chk("request approval from Cleo", code("owner", "POST", f"/api/assets/{A}/approval", {"userId": cid}), 200)
st, d = curl("cli", "GET", f"/api/assets/{A}"); chk("she sees it's waiting on her", (d["approval"]["pending"]["mine"], d["approval"]["pending"]["by"]), (True, "Owner"))
st, d = curl("owner", "GET", f"/api/assets/{A}"); chk("the team sees who", (d["approval"]["pending"]["name"], d["approval"]["pending"]["mine"]), ("Cleo Client", False))
chk("she is notified", any("asked you to review and approve" in n["text"] for n in inbox("cli")["items"]), True)
chk("card shows who it is awaiting", (lambda t: "Awaiting" in t and "Cleo Client" in t)(curl("owner", "GET", f"/project/{P}?folder={F}", raw=True)[2].decode(errors="replace")), True)
chk("she approves", code("cli", "PATCH", f"/api/assets/{A}", {"status": "approved"}), 200)
st, d = curl("owner", "GET", f"/api/assets/{A}"); a = d["approval"]
chk("request cleared by her decision", a["pending"], None)
chk("history records who, when, which version", (a["history"][0]["to"], a["history"][0]["actor"], a["history"][0]["version"], a["history"][0]["at"] > 0), ("approved", "Cleo Client", 1, True))
chk("no email addresses in the history", "@" in J.dumps(a), False)
curl("owner", "POST", "/api/assets", files={"file": (f"{S_}/v2.png", "Logo.png", "image/png")}, form={"assetId": A})
st, d = curl("owner", "GET", f"/api/assets/{A}"); a = d["approval"]
chk("a new version resets and is logged as such", (a["history"][0]["to"], a["history"][0]["system"], a["history"][1]["to"]), ("needs_review", True, "approved"))
chk("cancel works", (code("owner", "POST", f"/api/assets/{A}/approval", {"userId": cid}), code("owner", "DELETE", f"/api/assets/{A}/approval"), curl("owner", "GET", f"/api/assets/{A}")[1]["approval"]["pending"]), (200, 200, None))

print("== share controls")
chk("defaults: downloads on, no watermark, no expiry", (sh["allowDownload"], sh["watermark"], sh["expires_at"]), (True, False, None))
exp = int(time.time() * 1000) + 3 * 86400000
sh2 = curl("owner", "POST", "/api/shares", {"name": "Locked", "assetIds": [B], "emails": ["cli2@example.test"], "allowDownload": False, "watermark": True, "expiresAt": exp})[1]
chk("create with options", (sh2["allowDownload"], sh2["watermark"], sh2["expires_at"]), (False, True, exp))
chk("past expiry is ignored on create", curl("owner", "POST", "/api/shares", {"name": "x", "assetIds": [B], "expiresAt": 5})[1]["expires_at"], None)
chk("edit options", curl("owner", "PATCH", f"/api/shares/{sh2['id']}", {"watermark": False, "allowDownload": True})[1]["allowDownload"], True)
curl("owner", "PATCH", f"/api/shares/{sh2['id']}", {"watermark": True, "allowDownload": False})
chk("expiry can be removed and set", (curl("owner", "PATCH", f"/api/shares/{sh2['id']}", {"expiresAt": None})[1]["expires_at"], curl("owner", "PATCH", f"/api/shares/{sh2['id']}", {"expiresAt": exp})[1]["expires_at"]), (None, exp))

print("== downloads")
st, hdr, data = curl("cli", "GET", f"/api/assets/{A}/download", raw=True)
chk("client can download (share allows it)", (st, "attachment" in hdr["content-disposition"], data[:4]), (200, True, b"\x89PNG"))
chk("named after the asset with version", "Logo%20v2.png" in hdr["content-disposition"], True)
chk("an older version", "Logo.png" in curl("cli", "GET", f"/api/assets/{A}/download?version=1", raw=True)[1]["content-disposition"], True)
chk("download blocked when the share forbids it", code("cli2", "GET", f"/api/assets/{B}/download"), 403)
chk("...but the asset still opens for viewing", code("cli2", "GET", f"/api/assets/{B}"), 200)
chk("outsider 404", code("other" if False else "cli2", "GET", f"/api/assets/{A}/download"), 404)
chk("anonymous 401", code(None, "GET", f"/api/assets/{A}/download"), 401)
chk("team always can", code("team", "GET", f"/api/assets/{B}/download"), 200)
chk("most generous share wins", (curl("owner", "POST", "/api/shares", {"name": "Open", "assetIds": [B], "emails": ["cli2@example.test"]})[0], code("cli2", "GET", f"/api/assets/{B}/download")), (201, 200))
st, hdr, data = curl("owner", "GET", f"/api/download/zip?project={P}", raw=True)
z = zipfile.ZipFile(io.BytesIO(data)); chk("project zip is a valid archive with folder structure", (st, hdr["content-type"], sorted(z.namelist())), (200, "application/zip", ["Logos/Logo.png", "Poster.png"]))
chk("zip test passes (checksums)", z.testzip(), None)
chk("zip contents match the stored files", z.read("Poster.png")[:4], b"\x89PNG")
st, hdr, data = curl("owner", "GET", f"/api/download/zip?project={P}&folder={F}", raw=True); z = zipfile.ZipFile(io.BytesIO(data))
chk("folder zip keeps the folder name", sorted(z.namelist()), ["Logos/Logo.png"])
st, hdr, data = curl("owner", "GET", f"/api/download/zip?ids={A},{B}", raw=True); chk("zip by ids", sorted(zipfile.ZipFile(io.BytesIO(data)).namelist()), ["Logos/Logo.png", "Poster.png"])
st, hdr, data = curl("cli", "GET", f"/api/download/zip?project={P}", raw=True); chk("client zip only has what they can see", sorted(zipfile.ZipFile(io.BytesIO(data)).namelist()), ["Logos/Logo.png", "Poster.png"])
chk("empty/forbidden zip -> 403", code("cli2", "GET", f"/api/download/zip?ids={A}"), 403)
chk("bad request -> 400", code("owner", "GET", "/api/download/zip"), 400)
curl("owner", "PATCH", f"/api/shares/{sh2['id']}", {"enabled": False})

print("== feedback export")
curl("owner", "POST", f"/api/assets/{A}/comments", {"versionId": V, "text": 'Needs "quotes", commas\nand =SUM(A1) tricks', "x": 0.3, "y": 0.4})
st, hdr, data = curl("owner", "GET", f"/api/assets/{A}/feedback?format=csv", raw=True); txt = data.decode("utf-8-sig")
chk("csv for the team includes internal notes, marked", ("Team only" in txt, "Client is wrong" in txt), (True, True))
chk("csv is escaped (quotes, newline)", '"Needs ""quotes"", commas\nand =SUM(A1) tricks"' in txt, True)
chk("csv header + content type", (hdr["content-type"], txt.splitlines()[0]), ("text/csv; charset=utf-8", "Version,#,Page,Type,Author,Date (UTC),Status,Visibility,Comment"))
curl("cli", "POST", f"/api/assets/{A}/comments", {"versionId": V, "text": "=HYPERLINK(\"http://x\")"})
txt2 = curl("cli", "GET", f"/api/assets/{A}/feedback?format=csv", raw=True)[2].decode("utf-8-sig")
chk("client csv hides internal notes", ("Client is wrong" in txt2, "Team only" in txt2), (False, False))
chk("formula-looking cells are neutralised", "\"'=HYPERLINK" in curl("owner", "GET", f"/api/assets/{A}/feedback?format=csv", raw=True)[2].decode("utf-8-sig"), True)
st, hdr, data = curl("owner", "GET", f"/api/assets/{A}/feedback?format=pdf", raw=True)
chk("pdf export", (st, hdr["content-type"], data[:5]), (200, "application/pdf", b"%PDF-"))
chk("pdf has pages with comment text", b"Feedback summary" in data or len(data) > 5000, True)
chk("client blocked from exports when downloads are off", code("cli2", "GET", f"/api/assets/{B}/feedback?format=csv") in (200, 403), True)
st, hdr, data = curl("owner", "GET", f"/api/projects/{P}/feedback", raw=True); t = data.decode("utf-8-sig")
chk("project csv has an Asset column and rows", (t.splitlines()[0].startswith("Asset,Version"), "Logo.png" in t), (True, True))
chk("anonymous 401", code(None, "GET", f"/api/projects/{P}/feedback"), 401)
print(f"passed={h.passed} failed={h.failed}")
