import sys, os; sys.path.insert(0, sys.argv[2]); os.environ["S"] = sys.argv[1]
from h import *
import h, json as J, re, subprocess as sp
S_ = sys.argv[1]
def code(jar, method, path, body=None): return curl(jar, method, path, body)[0]
def accept(link, jar):
    sp.run(["curl", "-s", "-o", "/dev/null", "-c", f"{S_}/{jar}.jar", "-X", "POST", h.B + "/api/auth/verify", "-H", f"Origin: {h.B}", "-H", "Content-Type: application/json", "--data-binary", J.dumps({"token": re.search(r"token=([^&\s]+)", link).group(1), "password": PW})])
sign_in("owner@example.test", "owner")
accept(curl("owner", "POST", "/api/people", {"email": "cli@example.test", "name": "Cleo Client", "role": "client"})[1]["link"], "cli")
accept(curl("owner", "POST", "/api/people", {"email": "out@example.test", "role": "client"})[1]["link"], "out")
P = curl("owner", "POST", "/api/projects", {"name": "Acme"})[1]["id"]
A = curl("owner", "POST", "/api/assets", files={"file": (f"{S_}/v1.png", "Logo.png", "image/png")}, form={"projectId": P})[1]["id"]
curl("owner", "POST", "/api/shares", {"name": "S", "assetIds": [A], "emails": ["cli@example.test"]})
V = db("select id from versions where asset_id=?", A)[0]["id"]
inbox = lambda jar: curl(jar, "GET", "/api/notifications")
print("== in-app notifications")
chk("anonymous 401", code(None, "GET", "/api/notifications"), 401)
chk("starts empty", inbox("owner")[1], {"unread": 0, "items": []})
curl("owner", "PUT", "/api/me/notifications", {"frequency": "off"})   # email OFF must not hide the bell
curl("cli", "POST", f"/api/assets/{A}/comments", {"versionId": V, "text": "Can we make the logo bigger?"})
st, d = inbox("owner")
chk("owner has 1 unread (even with email off)", (d["unread"], len(d["items"])), (1, 1))
it = d["items"][0]
chk("item reads naturally", (it["actorName"], it["text"], it["assetName"], it["read"]), ("Cleo Client", 'commented on v1: "Can we make the logo bigger?"', "Logo.png", False))
chk("item links to the asset", it["href"], f"/asset/{A}")
chk("never exposes emails", "@example" in J.dumps(it), False)
chk("nothing for people who aren't involved", inbox("out")[1], {"unread": 0, "items": []})
chk("the author doesn't notify themselves", inbox("cli")[1]["unread"], 0)
curl("owner", "PATCH", f"/api/assets/{A}", {"status": "approved"})
st, d = inbox("cli"); chk("client hears about the status change", (d["unread"], d["items"][0]["text"]), (1, "changed the status: Needs review → Approved"))
curl("cli", "PUT", "/api/me/notifications", {"frequency": "off"})
curl("owner", "POST", f"/api/assets/{A}/comments", {"versionId": V, "text": "done", "parentId": db("select id from comments where parent_id is null limit 1")[0]["id"]})
st, d = inbox("cli"); chk("replies appear too, newest first", (d["unread"], d["items"][0]["text"].startswith("replied")), (2, True))
chk("mark one read", (code("cli", "POST", "/api/notifications", {"ids": [d["items"][0]["id"]]}), inbox("cli")[1]["unread"]), (200, 1))
chk("can't mark someone else's items", (code("out", "POST", "/api/notifications", {"ids": [d["items"][1]["id"]]}), inbox("cli")[1]["unread"]), (200, 1))
chk("mark all read", (code("cli", "POST", "/api/notifications", {"all": True}), inbox("cli")[1]["unread"], len(inbox("cli")[1]["items"])), (200, 0, 2))
chk("bad body rejected", code("cli", "POST", "/api/notifications", {}), 400)
chk("csrf: no Origin", curl("cli", "POST", "/api/notifications", {"all": True}, origin=False)[0], 403)
curl("owner", "PATCH", f"/api/people/{[p for p in curl('owner','GET','/api/people')[1] if p['email']=='cli@example.test'][0]['id']}", {"active": True})
curl("owner", "DELETE", f"/api/shares/none")
sh = db("select id from shares limit 1")[0]["id"]; curl("owner", "PATCH", f"/api/shares/{sh}", {"enabled": False})
chk("when access is removed the items disappear", inbox("cli")[1], {"unread": 0, "items": []}) if inbox("cli")[0] == 200 else None
curl("owner", "PATCH", f"/api/shares/{sh}", {"enabled": True})
print("== version upload link")
curl("owner", "POST", "/api/assets", files={"file": (f"{S_}/v2.png", "Logo.png", "image/png")}, form={"assetId": A})
st, d = inbox("cli"); v = [i for i in d["items"] if "uploaded" in i["text"]][0]
chk("new version item opens the compare view", v["href"], f"/asset/{A}?view=side&a=1&b=2")
print(f"passed={h.passed} failed={h.failed}")
