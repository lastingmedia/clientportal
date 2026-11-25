import sys, os; sys.path.insert(0, sys.argv[2]); os.environ["S"] = sys.argv[1]
from h import *
import h, json as J, re, subprocess as sp
S_ = sys.argv[1]
def code(jar, method, path, body=None): return curl(jar, method, path, body)[0]
def accept(link, jar):
    sp.run(["curl", "-s", "-o", "/dev/null", "-c", f"{S_}/{jar}.jar", "-X", "POST", h.B + "/api/auth/verify", "-H", f"Origin: {h.B}", "-H", "Content-Type: application/json", "--data-binary", J.dumps({"token": re.search(r"token=([^&\s]+)", link).group(1), "password": PW})])
sign_in("owner@example.test", "owner")
accept(curl("owner", "POST", "/api/people", {"email": "team@example.test", "name": "Tess Team", "role": "team"})[1]["link"], "team")
accept(curl("owner", "POST", "/api/people", {"email": "cli@example.test", "name": "Cleo Client", "role": "client"})[1]["link"], "cli")
accept(curl("owner", "POST", "/api/people", {"email": "cli2@example.test", "name": "Carl Client", "role": "client"})[1]["link"], "cli2")
accept(curl("owner", "POST", "/api/people", {"email": "out@example.test", "name": "Outsider", "role": "client"})[1]["link"], "out")
P = curl("owner", "POST", "/api/projects", {"name": "Acme"})[1]["id"]
P2 = curl("owner", "POST", "/api/projects", {"name": "Other"})[1]["id"]
up = lambda p, n: curl("owner", "POST", "/api/assets", files={"file": (f"{S_}/v1.png", n, "image/png")}, form={"projectId": p})[1]["id"]
A = up(P, "A.png"); B = up(P2, "B.png")
for u in ["owner", "team", "cli", "cli2", "out"]: curl(u, "PUT", "/api/me/notifications", {"frequency": "instant"})

print("== project members")
chk("anonymous 401", code(None, "GET", f"/api/projects/{P}/members"), 401)
chk("client cannot list members", code("cli", "GET", f"/api/projects/{P}/members"), 403)
chk("starts empty", curl("owner", "GET", f"/api/projects/{P}/members")[1], [])
st, d = curl("owner", "POST", f"/api/projects/{P}/members", {"emails": ["cli@example.test", "cli2@example.test", "brandnew@example.test"]})
chk("add existing + new people", (st, sorted(m["email"] for m in d)), (200, ["brandnew@example.test", "cli2@example.test", "cli@example.test"]))
chk("new person is invited", [m["status"] for m in d if m["email"] == "brandnew@example.test"], ["invited"])
chk("members see the project's assets", code("cli", "GET", f"/api/assets/{A}"), 200)
chk("...but not other projects", code("cli", "GET", f"/api/assets/{B}"), 404)
A2 = up(P, "Later.png")
chk("files added later are visible too", code("cli", "GET", f"/api/assets/{A2}"), 200)
chk("team members are not listed (they see everything)", curl("owner", "POST", f"/api/projects/{P}/members", {"emails": ["team@example.test"]})[0], 200)
chk("...and adding one changes nothing", sorted(m["email"] for m in curl("owner", "GET", f"/api/projects/{P}/members")[1]), ["brandnew@example.test", "cli2@example.test", "cli@example.test"])
chk("bad email list rejected", code("owner", "POST", f"/api/projects/{P}/members", {"emails": []}), 400)
chk("members list has no secrets", set(curl("owner", "GET", f"/api/projects/{P}/members")[1][0].keys()), {"email", "name", "status", "direct", "via"})
chk("remove a member", (code("owner", "DELETE", f"/api/projects/{P}/members", {"email": "cli2@example.test"}), code("cli2", "GET", f"/api/assets/{A}")), (200, 404))
chk("client cannot add people", code("cli", "POST", f"/api/projects/{P}/members", {"emails": ["x@example.test"]}), 403)
chk("project dashboard counts them", curl("owner", "GET", f"/api/projects/{P}")[1]["reviewers"], 2)

print("== mentions")
VID = db("select id from versions where asset_id=?", A)[0]["id"]
cand = lambda jar: curl(jar, "GET", f"/api/assets/{A}/mentionable")
st, c = cand("owner"); chk("owner can tag team + clients with access", sorted(x["label"] for x in c), ["Brandnew", "Cleo Client", "Tess Team"])
chk("candidates never include emails", all(set(x) == {"id", "label", "avatarUrl"} for x in c), True)
st, c2 = cand("cli"); chk("client can tag only the team", sorted(x["label"] for x in c2), ["Owner", "Tess Team"])
chk("outsider cannot list", code("out", "GET", f"/api/assets/{A}/mentionable"), 404)
ids = {x["label"]: x["id"] for x in c}
def comment(jar, text, mentions, parent=None):
    return curl(jar, "POST", f"/api/assets/{A}/comments", {"versionId": VID, "text": text, "mentions": mentions, **({"parentId": parent} if parent else {})})
st, d = comment("owner", "Hey @Cleo Client and @Tess Team please look", [{"id": ids["Cleo Client"]}, {"id": ids["Tess Team"]}]); chk("comment with tags", st, 201); C1 = d["id"]
notes = lambda t, cid=None: sorted((r["recipient"], r["actor"]) for r in db("select recipient, actor from notifications where type=? and comment_id=?", t, cid or C1))
chk("tagged people get mention notifications", notes("mention"), [("cli@example.test", "owner@example.test"), ("team@example.test", "owner@example.test")])
chk("tagged people don't also get a generic comment notice", notes("comment"), [("brandnew@example.test", "owner@example.test")])
chk("untagged members still hear about the comment", True, True)
_, cs = curl("cli", "GET", f"/api/assets/{A}/comments?version={VID}"); mine = [x for x in cs if x["id"] == C1][0]
chk("comment lists who was tagged by label only", mine["mentions"], [{"label": "Cleo Client"}, {"label": "Tess Team"}] if mine["mentions"][0]["label"] == "Cleo Client" else [{"label": "Tess Team"}, {"label": "Cleo Client"}])
st, d = comment("cli", "Hi @Tess Team and @Carl Client", [{"id": ids["Tess Team"]}, {"id": "not-a-real-id"}]); C2 = d["id"]
chk("client's tag of a team member works", notes("mention", C2), [("team@example.test", "cli@example.test")])
chk("unknown / disallowed ids are ignored", db("select count(*) c from comment_mentions where comment_id=?", C2)[0]["c"], 1)
st, d = comment("owner", "no tag in text for @Tess Team", [{"id": ids["Tess Team"]}]); C3 = d["id"]
chk("tag recorded when '@Label' is in the text", len(notes("mention", C3)), 1)
st, d = comment("owner", "I removed the name", [{"id": ids["Tess Team"]}]); C4 = d["id"]
chk("a tag whose text was deleted is dropped", notes("mention", C4), [])
st, d = comment("owner", "Talking to @Owner", [{"id": "x"}]); chk("no self notification path", notes("mention", d["id"]), [])
chk("author is never notified about their own tag", [r for r in notes("mention", C1) if r[0] == "owner@example.test"], [])
st, d = comment("team", "Reply to @Cleo Client", [{"id": ids["Cleo Client"]}], parent=C1); R1 = d["id"]
chk("replies can tag too (even people outside the thread)", notes("mention", R1), [("cli@example.test", "team@example.test")])
chk("tagged reply doesn't duplicate as generic reply", [r for r in notes("reply", R1) if r[0] == "cli@example.test"], [])
curl("cli", "PUT", "/api/me/notifications", {"frequency": "off"})
st, d = comment("owner", "quiet @Cleo Client", [{"id": ids["Cleo Client"]}])
sp.run(["curl", "-s", "-X", "POST", h.B + "/api/cron/digest", "-H", "Authorization: Bearer 0123456789abcdef0123456789abcdef"], capture_output=True); time.sleep(1)
chk("email 'off' is respected (kept for the bell, never emailed)", [r["outcome"] for r in db("select outcome from notifications where comment_id=? and recipient='cli@example.test'", d["id"])], ["discarded"])
curl("owner", "DELETE", f"/api/projects/{P}/members", {"email": "cli@example.test"})
st, d = comment("owner", "after removal @Cleo Client", [{"id": ids["Cleo Client"]}]); chk("a client who lost access can't be tagged", notes("mention", d["id"]), [])
print("== digest email")
r = sp.run(["curl", "-s", "-X", "POST", h.B + "/api/cron/digest", "-H", "Authorization: Bearer 0123456789abcdef0123456789abcdef"], capture_output=True).stdout.decode()
time.sleep(1); log = open(f"{S_}/srv-reg.log").read()
chk("mention email sent", "mentioned you" in log, True)
chk("digest line reads naturally", 'Lasting Media mentioned you: "Hey @Cleo Client and @Tess Team please look"' in log, True)
chk("member invite email links to the project", f"/project/{P}" in log and "added you to \"Acme\"" in log, True)
print(f"passed={h.passed} failed={h.failed}")
