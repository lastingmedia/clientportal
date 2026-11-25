import sys, os; sys.path.insert(0, sys.argv[2]); os.environ["S"] = sys.argv[1]
from h import *
import h, re as _re, subprocess as sp
S_ = sys.argv[1]
def tok(link): return _re.search(r"token=([^&\s]+)", link).group(1)
def accept(link, jar, pw=PW):
    sp.run(["curl", "-s", "-o", "/dev/null", "-c", f"{S_}/{jar}.jar", "-X", "POST", h.B + "/api/auth/verify", "-H", f"Origin: {h.B}", "-H", "Content-Type: application/json", "--data-binary", J.dumps({"token": tok(link), "password": pw})])
import json as J
def code(jar, method, path, body=None): return curl(jar, method, path, body)[0]
print("== password sign-in")
chk("unauthenticated -> 401", code(None, "GET", "/api/projects"), 401)
st1, b1 = curl(None, "POST", "/api/auth/login", {"email": "owner@example.test", "password": "whatever-123"})
st2, b2 = curl(None, "POST", "/api/auth/login", {"email": "nobody@example.test", "password": "whatever-123"})
chk("wrong password and unknown email look identical", (st1, b1, st2, b2), (401, {"error": "Incorrect email or password"}, 401, {"error": "Incorrect email or password"}))
chk("admin from environment has no password yet", curl(None, "POST", "/api/auth/login", {"email": "owner@example.test", "password": PW})[0], 401)
n0 = open(f"{S_}/srv-reg.log").read().count("auth/verify?token")
curl(None, "POST", "/api/auth/request", {"email": "owner@example.test"}); time.sleep(1.5)
link = _re.findall(r"http[^\s]*auth/verify\?token=[^&\s]+", open(f"{S_}/srv-reg.log").read())[-1]
chk("reset link was issued for the admin", open(f"{S_}/srv-reg.log").read().count("auth/verify?token") > n0, True)
chk("short password rejected", curl(None, "POST", "/api/auth/verify", {"token": tok(link), "password": "short"})[0], 400)
accept(link, "owner")
chk("admin signed in by choosing a password", code("owner", "GET", "/api/projects"), 200)
chk("link works only once", curl(None, "POST", "/api/auth/verify", {"token": tok(link), "password": PW})[0], 400)
chk("password login now works", curl(None, "POST", "/api/auth/login", {"email": "OWNER@example.test", "password": PW})[0], 200)
chk("unknown email gets no link (still ok:true)", curl(None, "POST", "/api/auth/request", {"email": "ghost@example.test"}), (200, {"ok": True}))
sign_in("owner@example.test", "owner2")
chk("change password: wrong current rejected", code("owner2", "POST", "/api/auth/password", {"current": "nope-nope-1234", "password": "Another-pass-999"}), 400)
chk("change password: too short rejected", code("owner2", "POST", "/api/auth/password", {"current": PW, "password": "x"}), 400)
for i in range(11): last = code(None, "POST", "/api/auth/login", {"email": "brute@example.test", "password": f"guess-{i}-0000"})
chk("repeated bad logins are rate limited", last, 429)

print("== people: team members and clients")
chk("anonymous cannot list people", code(None, "GET", "/api/people"), 401)
st, d = curl("owner", "POST", "/api/people", {"email": "Team@Example.test", "name": "Tess Team", "role": "team"}); chk("admin adds a team member", st, 201)
TEAM = d["id"]; TLINK = d["link"]
chk("duplicate email -> 409", code("owner", "POST", "/api/people", {"email": "team@example.test", "role": "client"}), 409)
chk("bad role rejected", code("owner", "POST", "/api/people", {"email": "x@example.test", "role": "admin"}), 400)
chk("invited team member can't sign in yet", curl(None, "POST", "/api/auth/login", {"email": "team@example.test", "password": PW})[0], 401)
accept(TLINK, "team")
chk("team member signed in via invitation", code("team", "GET", "/api/projects"), 200)
st, d = curl("team", "POST", "/api/people", {"email": "cli@example.test", "name": "Cleo Client", "role": "client"}); chk("team member can add a client", st, 201); CLI = d["id"]; CLINK = d["link"]
chk("team member cannot add team members", code("team", "POST", "/api/people", {"email": "t2@example.test", "role": "team"}), 403)
chk("team member cannot remove another team member/admin", code("team", "DELETE", f"/api/people/{TEAM}"), 403)
accept(CLINK, "cli")

print("== client sees only what is shared")
st, d = curl("owner", "POST", "/api/projects", {"name": "Acme"}); P = d["id"]
st, d = curl("owner", "POST", f"/api/projects/{P}/folders", {"name": "Logos"}); F = d["id"]
st, d = curl("owner", "POST", f"/api/projects/{P}/folders", {"name": "Sub", "parentId": F}); FS = d["id"]
st, d = curl("owner", "POST", f"/api/projects/{P}/folders", {"name": "Private"}); FP = d["id"]
def up(folder, name, path="v1.png"):
    st, d = curl("owner", "POST", "/api/assets", files={"file": (f"{S_}/{path}", name, "image/png")}, form={"projectId": P, "folderId": folder}); return d["id"]
A1 = up(F, "In logos.png"); A2 = up(FP, "Secret.png")
chk("client with no shares sees no projects", curl("cli", "GET", "/api/projects")[1], [])
chk("client cannot open people", code("cli", "GET", "/api/people"), 403)
chk("client cannot open an unshared asset", code("cli", "GET", f"/api/assets/{A1}"), 404)
st, d = curl("owner", "POST", "/api/shares", {"name": "Logos for Cleo", "scope": {"type": "folder", "id": F}, "emails": ["cli@example.test"]}); chk("share a folder (auto)", st, 201); SH = d["id"]
chk("share is scoped to the folder", (d["scope_type"], d["scope_id"], len(d["assets"])), ("folder", F, 1))
chk("client sees the shared asset", [a["name"] for a in curl("cli", "GET", "/api/assets")[1]["items"]], ["In logos.png"])
chk("...but not the private folder's asset", code("cli", "GET", f"/api/assets/{A2}"), 404)
A3 = up(F, "Added later.png"); A4 = up(FS, "In subfolder.png"); A5 = up(FP, "Still private.png")
chk("new uploads into the folder (and subfolder) appear automatically", sorted(a["name"] for a in curl("cli", "GET", "/api/assets")[1]["items"]), ["Added later.png", "In logos.png", "In subfolder.png"])
chk("uploads elsewhere stay hidden", code("cli", "GET", f"/api/assets/{A5}"), 404)
curl("owner", "PATCH", f"/api/assets/{A3}", {"folderId": FP})
chk("moving an asset out removes access", code("cli", "GET", f"/api/assets/{A3}"), 404)
curl("owner", "PATCH", f"/api/assets/{A2}", {"folderId": F})
chk("moving an asset in grants access", code("cli", "GET", f"/api/assets/{A2}"), 200)
curl("owner", "PATCH", f"/api/folders/{FP}", {"parentId": FS})
chk("moving a folder into the shared tree shares its contents", code("cli", "GET", f"/api/assets/{A5}"), 200)
chk("client dashboard lists the project", [p["name"] for p in curl("cli", "GET", "/api/projects")[1]], ["Acme"])
chk("client sees share in people list as N assets", [p["assets"] for p in curl("owner", "GET", "/api/people")[1] if p["email"] == "cli@example.test"][0] >= 4, True)
chk("shares for the folder are listed in the project", [s["id"] for s in curl("owner", "GET", f"/api/shares?project={P}")[1]], [SH])
chk("client can comment on a shared asset", code("cli", "POST", f"/api/assets/{A1}/comments", {"versionId": db("select id from versions where asset_id=?", A1)[0]["id"], "text": "hi"}), 201)
chk("turning the share off removes access", (curl("owner", "PATCH", f"/api/shares/{SH}", {"enabled": False})[0], code("cli", "GET", f"/api/assets/{A1}")), (200, 404))
curl("owner", "PATCH", f"/api/shares/{SH}", {"enabled": True})
st, d = curl("owner", "POST", "/api/shares", {"name": "Whole project", "scope": {"type": "project", "id": P}, "emails": ["newbie@example.test"]})
chk("share by new email creates an invited client account", [(p["status"], p["role"]) for p in curl("owner", "GET", "/api/people")[1] if p["email"] == "newbie@example.test"], [("invited", "client")])
chk("project-wide share covers everything in the project", len(d["assets"]), 5)
chk("scope target must exist", code("owner", "POST", "/api/shares", {"name": "x", "scope": {"type": "folder", "id": "nope"}}), 400)

print("== turning off / removing people")
chk("owner turns client off", code("owner", "PATCH", f"/api/people/{CLI}", {"active": False}), 200)
chk("client's session stops working at once", code("cli", "GET", "/api/projects"), 401)
chk("and they can't sign in", curl(None, "POST", "/api/auth/login", {"email": "cli@example.test", "password": PW})[0], 401)
chk("no reset link for a turned-off account", (curl(None, "POST", "/api/auth/request", {"email": "cli@example.test"})[0], code("owner", "POST", f"/api/people/{CLI}/link", {})), (200, 400))
chk("turn back on", code("owner", "PATCH", f"/api/people/{CLI}", {"active": True}), 200)
sign_in("cli@example.test", "cli")
chk("works again", code("cli", "GET", "/api/projects"), 200)
chk("owner removes the client", code("owner", "DELETE", f"/api/people/{CLI}"), 200)
chk("session gone", code("cli", "GET", "/api/projects"), 401)
chk("their share reviewer rows are gone", db("select count(*) c from share_reviewers where email='cli@example.test'")[0]["c"], 0)
chk("comments they wrote remain", db("select count(*) c from comments where author='cli@example.test'")[0]["c"], 1)
st, d = curl("owner", "GET", "/api/people"); env = [p for p in d if p["email"] == "owner@example.test"][0]
chk("environment admin cannot be removed or turned off", (code("owner", "DELETE", f"/api/people/{env['id']}"), code("owner", "PATCH", f"/api/people/{env['id']}", {"active": False})), (400, 400))
tid = [p["id"] for p in d if p["email"] == "owner@example.test"][0]
chk("admin disables the team member -> session dies", (code("owner", "PATCH", f"/api/people/{TEAM}", {"active": False}), code("team", "GET", "/api/projects")), (200, 401))
chk("only environment/admin owners can see team page data", code("owner", "GET", "/api/people"), 200)
print(f"passed={h.passed} failed={h.failed}")
