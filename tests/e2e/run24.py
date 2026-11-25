import sys, os; sys.path.insert(0, sys.argv[2]); os.environ["S"] = sys.argv[1]
from h import *
import h, json as J
S_ = sys.argv[1]
sign_in("owner@example.test", "owner")
def code(jar, method, path, body=None): return curl(jar, method, path, body)[0]
def page(jar, path): return curl(jar, "GET", path, raw=True)[0]
st, d = curl("owner", "POST", "/api/people", {"email": "team@example.test", "role": "team"}); import re
subprocess_tok = re.search(r"token=([^&\s]+)", d["link"]).group(1)
import subprocess as sp
sp.run(["curl", "-s", "-o", "/dev/null", "-c", f"{S_}/team.jar", "-X", "POST", h.B + "/api/auth/verify", "-H", f"Origin: {h.B}", "-H", "Content-Type: application/json", "--data-binary", J.dumps({"token": subprocess_tok, "password": PW})])
st, d = curl("owner", "POST", "/api/people", {"email": "cli@example.test", "role": "client"})
sp.run(["curl", "-s", "-o", "/dev/null", "-c", f"{S_}/cli.jar", "-X", "POST", h.B + "/api/auth/verify", "-H", f"Origin: {h.B}", "-H", "Content-Type: application/json", "--data-binary", J.dumps({"token": re.search(r"token=([^&\s]+)", d["link"]).group(1), "password": PW})])

print("== settings access")
chk("anonymous -> 401", code(None, "GET", "/api/settings"), 401)
chk("client cannot read site settings", code("cli", "GET", "/api/settings"), 403)
chk("team member can read", code("team", "GET", "/api/settings"), 200)
chk("team member cannot change", code("team", "PATCH", "/api/settings", {"workspaceName": "Hack"}), 403)
chk("client cannot change", code("cli", "PATCH", "/api/settings", {"workspaceName": "Hack"}), 403)
chk("csrf: no Origin", curl("owner", "PATCH", "/api/settings", {"workspaceName": "x"}, origin=False)[0], 403)
chk("admin pages open for admin", [page("owner", p) for p in ["/settings", "/settings/people", "/settings/site", "/settings/email", "/settings/system"]], [200] * 5)
chk("team member: account+people ok, admin pages 404", [page("team", p) for p in ["/settings", "/settings/people", "/settings/site", "/settings/email", "/settings/system"]], [200, 200, 404, 404, 404])
chk("client: only account", [page("cli", p) for p in ["/settings", "/settings/people", "/settings/site", "/settings/email", "/settings/system"]], [200, 404, 404, 404, 404])
chk("old /people redirects", page("owner", "/people") in (307, 308, 200), True)

print("== changing settings")
chk("defaults", curl("owner", "GET", "/api/settings")[1], {"workspaceName": "", "defaultFrequency": "15m", "sessionDays": 14, "require2fa": False})
chk("set site name", curl("owner", "PATCH", "/api/settings", {"workspaceName": "  Lasting   Media "})[1]["workspaceName"], "Lasting Media")
chk("name shows on the dashboard", "Lasting Media" in curl("owner", "GET", "/", raw=True)[2].decode(errors="replace"), True)
chk("over-long name rejected", code("owner", "PATCH", "/api/settings", {"workspaceName": "x" * 61}), 400)
chk("blank name resets", curl("owner", "PATCH", "/api/settings", {"workspaceName": ""})[1]["workspaceName"], "")
chk("bad frequency rejected", code("owner", "PATCH", "/api/settings", {"defaultFrequency": "weekly"}), 400)
chk("set default frequency", curl("owner", "PATCH", "/api/settings", {"defaultFrequency": "daily"})[1]["defaultFrequency"], "daily")
chk("a person with no choice gets the new default", curl("cli", "GET", "/api/me/notifications")[1].get("frequency"), "daily")
curl("cli", "PUT", "/api/me/notifications", {"frequency": "hourly"})
curl("owner", "PATCH", "/api/settings", {"defaultFrequency": "instant"})
chk("a person's own choice still wins", curl("cli", "GET", "/api/me/notifications")[1].get("frequency"), "hourly")
for bad in [0, 91, 1.5, "7", None]:
    chk(f"session days {bad!r} rejected", code("owner", "PATCH", "/api/settings", {"sessionDays": bad}), 400)
chk("set session days", curl("owner", "PATCH", "/api/settings", {"sessionDays": 3})[1]["sessionDays"], 3)
sign_in("owner@example.test", "owner3")
n = db("select count(*) c from sessions where expires_at between ? and ?", time.time()*1000 + 2.9*86400000, time.time()*1000 + 3.1*86400000)[0]["c"]
chk("new sessions last the chosen number of days", n >= 1, True)
print("== test email")
st, d = curl("owner", "POST", "/api/settings/test-email"); chk("test email (console mode without SMTP)", (st, d.get("ok"), d.get("mode")), (200, True, "console"))
chk("team member cannot send test email", code("team", "POST", "/api/settings/test-email"), 403)
print(f"passed={h.passed} failed={h.failed}")
