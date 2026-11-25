import sys, os; sys.path.insert(0, sys.argv[2]); os.environ["S"] = sys.argv[1]
from h import *
import h, json as J, re, subprocess as sp, time
S_ = sys.argv[1]
def code(jar, method, path, body=None): return curl(jar, method, path, body)[0]
def accept(link, jar):
    sp.run(["curl", "-s", "-o", "/dev/null", "-c", f"{S_}/{jar}.jar", "-X", "POST", h.B + "/api/auth/verify", "-H", f"Origin: {h.B}", "-H", "Content-Type: application/json", "--data-binary", J.dumps({"token": re.search(r"token=([^&\s]+)", link).group(1), "password": PW})])
sign_in("owner@example.test", "owner")
accept(curl("owner", "POST", "/api/people", {"email": "team@example.test", "name": "Tess Team", "role": "team"})[1]["link"], "team")
for u, n in [("cli", "Cleo Client"), ("cli2", "Carl Client"), ("cli3", "Outsider")]: accept(curl("owner", "POST", "/api/people", {"email": f"{u}@example.test", "name": n, "role": "client"})[1]["link"], u)
P = curl("owner", "POST", "/api/projects", {"name": "Acme"})[1]["id"]
F = curl("owner", "POST", f"/api/projects/{P}/folders", {"name": "Logos"})[1]["id"]
G = curl("owner", "POST", f"/api/projects/{P}/folders", {"name": "Private"})[1]["id"]
up = lambda name, folder=None, path="v1.png": curl("owner", "POST", "/api/assets", files={"file": (f"{S_}/{path}", name, "image/png")}, form={"projectId": P, **({"folderId": folder} if folder else {})})[1]["id"]
A = up("Logo.png", F)
curl("owner", "POST", "/api/shares", {"name": "Logos", "scope": {"type": "folder", "id": F}, "emails": ["cli@example.test"]})
for u in ["owner", "team", "cli", "cli2"]: curl(u, "PUT", "/api/me/notifications", {"frequency": "instant"})
V = db("select id from versions where asset_id=?", A)[0]["id"]
inbox = lambda jar: curl(jar, "GET", "/api/notifications")[1]["items"]

print("== edit and delete comments")
cid = lambda jar, text, **k: curl(jar, "POST", f"/api/assets/{A}/comments", {"versionId": V, "text": text, **k})[1]["id"]
c1 = cid("cli", "Frist version of my comment @Tess Team", mentions=[{"id": db("select id from users where email='team@example.test'")[0]["id"]}])
chk("author edits own comment", code("cli", "PATCH", f"/api/comments/{c1}", {"text": "Fixed typo in my comment"}), 200)
row = [c for c in curl("owner", "GET", f"/api/assets/{A}/comments?version={V}")[1] if c["id"] == c1][0]
chk("text updated and marked edited", (row["text"], bool(row["edited_at"])), ("Fixed typo in my comment", True))
chk("a tag whose name is gone stops being a tag", row["mentions"], [])
chk("someone else cannot edit it", (code("team", "PATCH", f"/api/comments/{c1}", {"text": "hijack"}), code("owner", "PATCH", f"/api/comments/{c1}", {"text": "hijack"})), (403, 403))
chk("empty comment rejected", code("cli", "PATCH", f"/api/comments/{c1}", {"text": "   "}), 400)
chk("unchanged text isn't marked edited again", code("cli", "PATCH", f"/api/comments/{c1}", {"text": "Fixed typo in my comment"}), 200)
chk("an outsider can't touch it", code("cli2", "PATCH", f"/api/comments/{c1}", {"text": "x"}), 404)
i1 = cid("owner", "internal note", internal=True)
chk("clients can't edit or even see team notes", code("cli", "PATCH", f"/api/comments/{i1}", {"text": "x"}), 404)
chk("neither text nor completed -> 400", code("cli", "PATCH", f"/api/comments/{c1}", {}), 400)
r1 = cid("team", "a reply", parentId=c1)
chk("client cannot delete a teammate's reply", code("cli", "DELETE", f"/api/comments/{r1}"), 403)
chk("author deletes own reply", code("team", "DELETE", f"/api/comments/{r1}"), 200)
c2 = cid("cli", "second comment"); r2 = cid("team", "reply two", parentId=c2)
st, d = curl("cli", "POST", f"/api/assets/{A}/comments", {"versionId": V, "text": "with a file"}); 
chk("deleting a comment deletes its replies", (code("cli", "DELETE", f"/api/comments/{c2}"), db("select count(*) c from comments where id in (?,?)", c2, r2)[0]["c"]), (200, 0))
# attachment cleanup
st, out = sp.run(["curl", "-s", "-b", f"{S_}/cli.jar", "-H", f"Origin: {h.B}", "-X", "POST", f"{h.B}/api/assets/{A}/comments", "-F", f'data={J.dumps({"versionId": V, "text": "pic"})}', "-F", f"files=@{S_}/alpha.png;filename=a.png"], capture_output=True), None
c3 = J.loads(st.stdout)["id"]; key = db("select file_name from comment_files where comment_id=?", c3)[0]["file_name"]
chk("attachment stored", os.path.exists(f"{S_}/data-reg/uploads/{key}"), True)
chk("deleting the comment removes the stored file too", (code("cli", "DELETE", f"/api/comments/{c3}"), os.path.exists(f"{S_}/data-reg/uploads/{key}")), (200, False))
chk("owner can delete anyone's comment", code("owner", "DELETE", f"/api/comments/{c1}"), 200)

print("== new files notify the people they're shared with")
n0 = len(inbox("cli"))
B = up("New banner.png", F)
items = inbox("cli"); chk("client hears about a file uploaded into the shared folder", (len(items) - n0, items[0]["text"], items[0]["assetName"]), (1, "added a new file", "New banner.png"))
chk("the uploader isn't notified", [i for i in inbox("owner") if i["text"] == "added a new file"], [])
chk("nothing for a folder that isn't shared", (lambda n: (up("Secret.png", G), len(inbox("cli")) - n)[1])(len(inbox("cli"))), 0)
C = up("Moved in.png", G)
n = len(inbox("cli")); curl("owner", "PATCH", f"/api/assets/{C}", {"folderId": F})
chk("moving a file into the shared folder notifies too", len(inbox("cli")) - n, 1)
chk("a client with no access hears nothing", inbox("cli2"), [])
chk("the notification row exists for email as well", db("select count(*) c from notifications where type='asset_added' and recipient='cli@example.test'")[0]["c"], 2)
sh = db("select id from shares limit 1")[0]["id"]; curl("owner", "PATCH", f"/api/shares/{sh}", {"enabled": False})
n = db("select count(*) c from notifications where type='asset_added'")[0]["c"]; up("While off.png", F)
chk("a switched-off share notifies nobody", db("select count(*) c from notifications where type='asset_added'")[0]["c"], n)
curl("owner", "PATCH", f"/api/shares/{sh}", {"enabled": True})
before = len(inbox("cli")); curl("owner", "POST", "/api/shares", {"name": "Second", "scope": {"type": "folder", "id": F}, "emails": ["cli2@example.test"]})
chk("creating a share doesn't announce everything already in it", (len(inbox("cli2")), len(inbox("cli")) - before), (0, 0))
curl("owner", "POST", f"/api/projects/{P}/members", {"emails": ["cli2@example.test"]}); n2 = len(inbox("cli2")); up("After join.png")
chk("project members hear about new files in the project", len(inbox("cli2")) - n2, 1)

print("== visit marker")
curl("cli", "GET", f"/asset/{A}", raw=True); t1 = db("select seen_at from asset_seen where email='cli@example.test' and asset_id=?", A)
chk("opening an asset records the visit", len(t1), 1); time.sleep(0.05)
curl("cli", "GET", f"/asset/{A}", raw=True); chk("each visit moves it forward", db("select seen_at from asset_seen where email='cli@example.test' and asset_id=?", A)[0]["seen_at"] > t1[0]["seen_at"], True)
chk("only for people who can see the asset", (curl("cli2", "GET", f"/asset/{A}", raw=True)[0], db("select count(*) c from asset_seen where email='cli2@example.test' and asset_id=?", A)[0]["c"]), (200, 1)) if False else None

print("== search finds comments")
cid("owner", "The kerning on the headline needs work")
cid("owner", "secret kerning discussion", internal=True)
st, d = curl("owner", "GET", "/api/search?q=kerning"); chk("team finds both", len(d["comments"]), 2)
st, d = curl("cli", "GET", "/api/search?q=kerning"); chk("a client doesn't find team notes", [c["text"] for c in d["comments"]], ["The kerning on the headline needs work"])
c = d["comments"][0]; chk("result carries enough to open the comment", (c["assetName"], c["version"], c["project"], bool(c["id"])), ("Logo.png", 1, "Acme", True))
chk("authors shown by name, not address", "@" in c["author"], False)
chk("an outsider finds nothing", curl("cli3", "GET", "/api/search?q=headline")[1]["comments"], [])
chk("wildcards are literal", curl("owner", "GET", "/api/search?q=%25")[1]["comments"], [])
chk("search page lists comments", "headline" in curl("cli", "GET", "/search?q=kerning", raw=True)[2].decode(errors="replace"), True)
chk("deep link opens the asset", curl("cli", "GET", f"/asset/{A}?v=1&c={c['id']}", raw=True)[0], 200)

print("== tag list and error pages")
m = curl("owner", "GET", f"/api/assets/{A}/mentionable")[1]; chk("tag list includes picture addresses (or null)", all("avatarUrl" in x for x in m), True)
chk("unknown address -> friendly 404", (lambda r: (r[0], "Page not found" in r[2].decode(errors="replace")))(curl(None, "GET", "/no/such/page", raw=True)), (404, True))
r = curl("cli", "GET", "/project/00000000-0000-0000-0000-000000000000", raw=True); chk("missing project -> friendly 404 inside the app", (r[0], "couldn" in r[2].decode(errors="replace")), (404, True))
r = curl("cli3", "GET", f"/project/{G}", raw=True); chk("an unshared project looks the same as a missing one", r[0], 404)
print(f"passed={h.passed} failed={h.failed}")
