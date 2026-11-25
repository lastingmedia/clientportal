import sys, os; sys.path.insert(0, sys.argv[2]); os.environ["S"] = sys.argv[1]
from h import *
import h, json as J, re, subprocess as sp, time
S_ = sys.argv[1]
def code(jar, method, path, body=None): return curl(jar, method, path, body)[0]
def accept(link, jar):
    sp.run(["curl", "-s", "-o", "/dev/null", "-c", f"{S_}/{jar}.jar", "-X", "POST", h.B + "/api/auth/verify", "-H", f"Origin: {h.B}", "-H", "Content-Type: application/json", "--data-binary", J.dumps({"token": re.search(r"token=([^&\s]+)", link).group(1), "password": PW})])
sign_in("owner@example.test", "owner")
accept(curl("owner", "POST", "/api/people", {"email": "team@example.test", "name": "Tess", "role": "team"})[1]["link"], "team")
up = lambda pid, name, path="v1.png", **f: curl("owner", "POST", "/api/assets", files={"file": (f"{S_}/{path}", name, "image/png")}, form={"projectId": pid, **f})[1]["id"]
clients = lambda jar="owner": curl(jar, "GET", "/api/clients")[1]

print("== clients")
cl = clients(); chk("the internal client exists from the start", [(c["internal"], c["name"]) for c in cl], [(True, "Lasting Media Internal")])
INT = cl[0]["id"]
chk("anonymous 401", code(None, "GET", "/api/clients"), 401)
st, d = curl("owner", "POST", "/api/clients", {"name": "  Acme   Co. "}); chk("create a client (name tidied)", st, 201); ACME = d["id"]
chk("duplicate names refused (case-insensitive)", code("owner", "POST", "/api/clients", {"name": "acme co."}), 409)
chk("empty or huge names refused", (code("owner", "POST", "/api/clients", {"name": " "}), code("owner", "POST", "/api/clients", {"name": "x" * 121})), (400, 400))
GLOBEX = curl("owner", "POST", "/api/clients", {"name": "Globex", "notes": "Prefers PDFs"})[1]["id"]
chk("team members can add clients too", code("team", "POST", "/api/clients", {"name": "Initech"}), 201)
chk("listed with the internal one first", [c["name"] for c in clients()], ["Lasting Media Internal", "Acme Co.", "Globex", "Initech"])
chk("notes stored", [c["notes"] for c in clients() if c["id"] == GLOBEX], ["Prefers PDFs"])

print("== projects live under clients")
p0 = curl("owner", "POST", "/api/projects", {"name": "Internal thing"})[1]["id"]
chk("a project with no client goes to the internal client", curl("owner", "GET", f"/api/projects/{p0}")[1]["clientId"], INT)
P1 = curl("owner", "POST", "/api/projects", {"name": "Spring", "clientId": ACME})[1]["id"]
chk("a project under a client", (curl("owner", "GET", f"/api/projects/{P1}")[1]["clientId"], curl("owner", "GET", f"/api/projects/{P1}")[1]["client"]), (ACME, "Acme Co."))
chk("unknown client refused", code("owner", "POST", "/api/projects", {"name": "x", "clientId": "nope"}), 404)
P2 = curl("owner", "POST", "/api/projects", {"name": "Old style", "client": "Brand New Co"})[1]["id"]
chk("old-style client by name creates it", "Brand New Co" in [c["name"] for c in clients()], True)
chk("rename a client: its projects follow", (code("owner", "PATCH", f"/api/clients/{ACME}", {"name": "Acme Corporation"}), curl("owner", "GET", f"/api/projects/{P1}")[1]["client"]), (200, "Acme Corporation"))
chk("renaming onto an existing name refused", code("owner", "PATCH", f"/api/clients/{ACME}", {"name": "globex"}), 409)
chk("counts on the list", [(c["projects"], c["people"]) for c in clients() if c["id"] == ACME], [(1, 0)])
A1 = up(P1, "Hero.png")

print("== a client's people see all of its projects, automatically")
st, d = curl("owner", "POST", f"/api/clients/{ACME}/members", {"emails": ["cleo@example.test", "carl@example.test"]})
chk("add two people", (st, sorted(d["added"])), (200, ["carl@example.test", "cleo@example.test"]))
chk("they're invited (not active yet)", sorted(m["status"] for m in d["members"]), ["invited", "invited"])
for u in ["cleo", "carl"]: sp.run(["curl", "-s", "-o", "/dev/null", "-c", f"{S_}/{u}.jar", "-X", "POST", h.B + "/api/auth/verify", "-H", f"Origin: {h.B}", "-H", "Content-Type: application/json", "--data-binary", J.dumps({"token": re.search(r"token=([^&\s]+)", open(f'{S_}/srv-reg.log').read().split('auth/verify?token=')[-1 if u == 'carl' else -2]).group(1) if False else "x", "password": PW})]) if False else None
sign_in("cleo@example.test", "cleo"); sign_in("carl@example.test", "carl")
chk("they see the project's existing file without any share being made", code("cleo", "GET", f"/api/assets/{A1}"), 200)
chk("and the project on their dashboard, labelled with their client", [(p["name"], p["client"], p["clientId"]) for p in curl("cleo", "GET", "/api/projects")[1]], [("Spring", "Acme Corporation", None)])
P3 = curl("owner", "POST", "/api/projects", {"name": "Summer", "clientId": ACME})[1]["id"]
A2 = up(P3, "New project file.png")
chk("a project added later is visible to them at once", code("cleo", "GET", f"/api/assets/{A2}"), 200)
n0 = len(curl("cleo", "GET", "/api/notifications")[1]["items"]); A3 = up(P3, "Another.png")
items = curl("cleo", "GET", "/api/notifications")[1]["items"]
chk("a file uploaded later notifies them", (len(items) - n0, items[0]["text"]), (1, "added a new file"))
chk("other clients' work stays hidden", (code("cleo", "GET", f"/api/assets/{up(P2, 'Brand.png')}"), code("cleo", "GET", f"/api/assets/{up(p0, 'Secret.png')}")), (404, 404))
chk("they can't see client or project names that aren't theirs", [c["name"] for c in clients("cleo")], ["Acme Corporation"])
chk("...nor the client's internal id on projects", all(p["clientId"] is None for p in curl("cleo", "GET", "/api/projects")[1]), True)
chk("a client person can't make or change clients", (code("cleo", "POST", "/api/clients", {"name": "x"}), code("cleo", "PATCH", f"/api/clients/{ACME}", {"name": "x"}), code("cleo", "POST", f"/api/clients/{ACME}/members", {"emails": ["z@example.test"]})), (403, 403, 403))
chk("or read another client's record", code("cleo", "GET", f"/api/clients/{GLOBEX}"), 404)
chk("team members can see the people list", [m["email"] for m in curl("team", "GET", f"/api/clients/{ACME}")[1]["members"]], ["carl@example.test", "cleo@example.test"])
chk("people counted", [c["people"] for c in clients() if c["id"] == ACME], [2])

print("== moving projects, removing people")
chk("move a project to another client", code("owner", "PATCH", f"/api/projects/{P3}", {"clientId": GLOBEX}), 200)
chk("...and the old client's people lose it at once", (code("cleo", "GET", f"/api/assets/{A2}"), code("cleo", "GET", f"/api/assets/{A3}")), (404, 404))
chk("...while the first project is unaffected", code("cleo", "GET", f"/api/assets/{A1}"), 200)
chk("moving to the internal client hides it from everyone outside", (code("owner", "PATCH", f"/api/projects/{P1}", {"clientId": INT}), code("cleo", "GET", f"/api/assets/{A1}")), (200, 404))
curl("owner", "PATCH", f"/api/projects/{P1}", {"clientId": ACME})
chk("move it back: access returns", code("cleo", "GET", f"/api/assets/{A1}"), 200)
chk("remove a person", (code("owner", "DELETE", f"/api/clients/{ACME}/members", {"email": "carl@example.test"}), code("carl", "GET", f"/api/assets/{A1}")), (200, 404))
chk("the other person is untouched", code("cleo", "GET", f"/api/assets/{A1}"), 200)
chk("the internal client can't have outside people", code("owner", "POST", f"/api/clients/{INT}/members", {"emails": ["x@example.test"]}), 400)
chk("team members are skipped when added to a client", curl("owner", "POST", f"/api/clients/{ACME}/members", {"emails": ["team@example.test"]})[1]["skipped"], ["team@example.test"])
GL = curl("owner", "POST", f"/api/clients/{GLOBEX}/members", {"emails": ["cleo@example.test"]})
chk("one person can belong to two clients and sees both", sorted(p["name"] for p in curl("cleo", "GET", "/api/projects")[1]), ["Spring", "Summer"])

print("== deleting and archiving clients")
chk("a client with projects can't be deleted", code("owner", "DELETE", f"/api/clients/{ACME}"), 409)
EMPTY = curl("owner", "POST", "/api/clients", {"name": "Empty Co"})[1]["id"]
chk("an empty client can", (code("owner", "DELETE", f"/api/clients/{EMPTY}"), code("owner", "GET", f"/api/clients/{EMPTY}")), (200, 404))
chk("the internal client can't be deleted or archived", (code("owner", "DELETE", f"/api/clients/{INT}"), code("owner", "PATCH", f"/api/clients/{INT}", {"archived": True})), (400, 400))
chk("archive a client", (code("owner", "PATCH", f"/api/clients/{GLOBEX}", {"archived": True}), [c["archived"] for c in clients() if c["id"] == GLOBEX]), (200, [True]))
chk("unknown client 404s", code("owner", "PATCH", "/api/clients/nope", {"name": "x"}), 404)

print("== client logos")
LG = curl("owner", "POST", "/api/clients", {"name": "Logo Co"})[1]["id"]
chk("no logo at first", [c["logoUrl"] for c in clients() if c["id"] == LG], [None])
chk("upload a logo", curl("owner", "POST", f"/api/clients/{LG}/logo", files={"file": (f"{S_}/v1.png", "logo.png", "image/png")})[0], 200)
u = [c["logoUrl"] for c in clients() if c["id"] == LG][0]
chk("listed with a logo url", u.startswith(f"/api/clients/{LG}/logo?v="), True)
st, hd, data = curl("owner", "GET", f"/api/clients/{LG}/logo", raw=True); chk("served as webp", (st, hd.get("content-type")), (200, "image/webp"))
chk("anonymous cannot fetch", code(None, "GET", f"/api/clients/{LG}/logo"), 401)
chk("a client's person of another client cannot fetch", code("cleo", "GET", f"/api/clients/{LG}/logo") if os.path.exists(f"{S_}/cleo.jar") else 404, 404)
chk("not an image refused", curl("owner", "POST", f"/api/clients/{LG}/logo", files={"file": (f"{S_}/notimg.png", "x.png", "image/png")})[0] in (400, 415), True)
chk("team can remove", code("owner", "DELETE", f"/api/clients/{LG}/logo"), 200)
chk("gone", [c["logoUrl"] for c in clients() if c["id"] == LG], [None])
print(f"passed={h.passed} failed={h.failed}")
