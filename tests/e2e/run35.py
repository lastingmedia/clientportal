import sys, os; sys.path.insert(0, sys.argv[2]); os.environ["S"] = sys.argv[1]
from h import *
import h
sign_in("owner@example.test", "owner")
print("== unsafe addresses are refused (the server must not be made to call internal services)")
def put(kind, url): return curl("owner", "PATCH", "/api/integrations", {kind: url})
for u in ["http://example.com/hook", "https://127.0.0.1/hook", "https://localhost/hook", "https://169.254.169.254/latest/meta-data/", "https://10.0.0.5/x", "https://192.168.1.10/x", "https://172.16.0.1/x", "https://[::1]/x", "https://0.0.0.0/x", "https://user:pw@example.com/x", "ftp://example.com/x", "not a url", "https://100.64.0.1/x"]:
    chk(f"webhook {u[:40]!r} refused", put("webhook", u)[0], 400)
chk("slack only accepts hooks.slack.com", put("slack", "https://example.com/services/T/B/x")[0], 400)
chk("...even over https to a public host", put("slack", "https://evil.example.org/hooks.slack.com")[0], 400)
chk("nothing got saved", curl("owner", "GET", "/api/integrations")[1]["webhook"], None)
chk("a real slack address is accepted", put("slack", "https://hooks.slack.com/services/T000/B000/XXXXXXXXXXXXXXXX")[0], 200)
chk("and shown masked", curl("owner", "GET", "/api/integrations")[1]["slack"].endswith("XXXX") and "T000" not in curl("owner", "GET", "/api/integrations")[1]["slack"], True)
chk("test to an unreachable address fails cleanly", curl("owner", "POST", "/api/integrations/test", {"target": "slack"})[0], 200)
print(f"passed={h.passed} failed={h.failed}")
