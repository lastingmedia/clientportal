import sys, os; sys.path.insert(0, sys.argv[2]); os.environ["S"] = sys.argv[1]
from h import *
import h, json as J, re, subprocess as sp, time, threading, hmac, hashlib
from http.server import BaseHTTPRequestHandler, HTTPServer
S_ = sys.argv[1]
GOT = []; MODE = {"status": 200}
class H(BaseHTTPRequestHandler):
    def do_POST(self):
        n = int(self.headers.get("Content-Length", 0)); body = self.rfile.read(n)
        GOT.append({"path": self.path, "headers": {k.lower(): v for k, v in self.headers.items()}, "body": body})
        if MODE["status"] == 302: self.send_response(302); self.send_header("Location", "http://127.0.0.1:1/x"); self.end_headers(); return
        self.send_response(MODE["status"]); self.end_headers(); self.wfile.write(b"ok")
    def log_message(self, *a): pass
srv = HTTPServer(("127.0.0.1", 8799), H); threading.Thread(target=srv.serve_forever, daemon=True).start()
def code(jar, method, path, body=None): return curl(jar, method, path, body)[0]
def accept(link, jar):
    sp.run(["curl", "-s", "-o", "/dev/null", "-c", f"{S_}/{jar}.jar", "-X", "POST", h.B + "/api/auth/verify", "-H", f"Origin: {h.B}", "-H", "Content-Type: application/json", "--data-binary", J.dumps({"token": re.search(r"token=([^&\s]+)", link).group(1), "password": PW})])
def wait(n, t=4):
    end = time.time() + t
    while time.time() < end and len(GOT) < n: time.sleep(0.1)
    return len(GOT)
sign_in("owner@example.test", "owner")
accept(curl("owner", "POST", "/api/people", {"email": "team@example.test", "name": "Tess", "role": "team"})[1]["link"], "team")
P = curl("owner", "POST", "/api/projects", {"name": "Acme"})[1]["id"]
A = curl("owner", "POST", "/api/assets", files={"file": (f"{S_}/v1.png", "Logo.png", "image/png")}, form={"projectId": P})[1]["id"]
V = db("select id from versions where asset_id=?", A)[0]["id"]
post = lambda text, **k: curl("owner", "POST", f"/api/assets/{A}/comments", {"versionId": V, "text": text, **k})

print("== access")
chk("anonymous 401", code(None, "GET", "/api/integrations"), 401)
chk("team members can't see integrations", (code("team", "GET", "/api/integrations"), code("team", "PATCH", "/api/integrations", {"slack": "x"}), code("team", "POST", "/api/integrations/test", {"target": "slack"})), (403, 403, 403))
chk("csrf", curl("owner", "PATCH", "/api/integrations", {"webhook": ""}, origin=False)[0], 403)
st, d = curl("owner", "GET", "/api/integrations"); chk("starts empty with default events", (d["slack"], d["webhook"], d["events"]), (None, None, ["comment", "status", "approval_request", "version"]))

print("== webhook")
URL = "http://127.0.0.1:8799/hook?token=SUPER-SECRET-PATH"
st, d = curl("owner", "PATCH", "/api/integrations", {"webhook": URL}); SEC = d["secret"]
chk("saved; a signing secret is shown once", (st, len(SEC), d["hasSecret"]), (200, 48, True))
chk("the address is never sent back whole", ("SUPER-SECRET-PATH" in J.dumps(d), "127.0.0.1" in d["webhook"]), (False, True))
chk("not shown again", curl("owner", "GET", "/api/integrations")[1]["secret"], None)
post("Please make the logo bigger", )
chk("a new comment is delivered", wait(1), 1)
g = GOT[0]; body = J.loads(g["body"])
chk("payload has what a receiving tool needs", (body["event"], body["actor"]["name"], body["asset"]["name"], body["project"]["name"], body["text"], body["asset"]["url"].endswith(f"/asset/{A}")), ("comment", "Owner", "Logo.png", "Acme", "Please make the logo bigger", True))
chk("signed with the secret", g["headers"].get("x-review-signature") == "sha256=" + hmac.new(SEC.encode(), g["body"], hashlib.sha256).hexdigest(), True)
chk("headers name the event", (g["headers"].get("x-review-event"), bool(g["headers"].get("x-review-delivery"))), ("comment", True))
chk("the query string in the address was kept", g["path"], "/hook?token=SUPER-SECRET-PATH")
n = len(GOT); post("secret strategy talk", internal=True); time.sleep(1.2)
chk("team-only comments are never sent", len(GOT), n)
cid = curl("owner", "GET", f"/api/assets/{A}/comments?version={V}")[1][0]["id"]
curl("owner", "POST", f"/api/assets/{A}/comments", {"versionId": V, "text": "a reply", "parentId": cid}); time.sleep(1.2)
chk("replies are off by default", len(GOT), n)
curl("owner", "PATCH", "/api/integrations", {"events": ["comment", "reply", "status"]})
curl("owner", "POST", f"/api/assets/{A}/comments", {"versionId": V, "text": "another reply", "parentId": cid}); wait(n + 1)
chk("...until you turn them on", (len(GOT) - n, J.loads(GOT[-1]["body"])["event"]), (1, "reply"))
n = len(GOT); curl("owner", "PATCH", f"/api/assets/{A}", {"status": "approved"}); wait(n + 1)
b = J.loads(GOT[-1]["body"]); chk("status changes are sent", (b["event"], b["detail"]), ("status", "needs_review → approved"))
n = len(GOT); curl("owner", "POST", "/api/assets", files={"file": (f"{S_}/v2.png", "Logo.png", "image/png")}, form={"assetId": A}); time.sleep(1.2)
chk("events left unticked aren't sent (new version)", len(GOT), n)
chk("test button sends a signed test event", (code("owner", "POST", "/api/integrations/test", {"target": "webhook"}), wait(n + 1) - n, J.loads(GOT[-1]["body"])["event"]), (200, 1, "test"))
chk("last delivery is remembered", curl("owner", "GET", "/api/integrations")[1]["last"]["webhook"]["ok"], True)
chk("bad test target", code("owner", "POST", "/api/integrations/test", {"target": "x"}), 400)
n = len(GOT); MODE["status"] = 500
curl("owner", "POST", f"/api/assets/{A}/comments", {"versionId": V, "text": "while it is broken"}); time.sleep(4.5)
chk("a failing receiver is retried once, then recorded", (len(GOT) - n, curl("owner", "GET", "/api/integrations")[1]["last"]["webhook"]["ok"]), (2, False))
chk("and the person's comment still went through", code("owner", "GET", f"/api/assets/{A}/comments?version={V}"), 200)
MODE["status"] = 302; n = len(GOT)
curl("owner", "POST", f"/api/assets/{A}/comments", {"versionId": V, "text": "redirect me"}); time.sleep(4.5)
chk("redirects are not followed", curl("owner", "GET", "/api/integrations")[1]["last"]["webhook"]["ok"], False)
MODE["status"] = 200
chk("new secret", (lambda d: (len(d["secret"]), d["secret"] != SEC))(curl("owner", "PATCH", "/api/integrations", {"newSecret": True})[1]), (48, True))

print("== slack")
n = len(GOT)
st, d = curl("owner", "PATCH", "/api/integrations", {"slack": "http://127.0.0.1:8799/slack/T0/B0/xyz"}); chk("slack address saved", (st, "T0/B0" in J.dumps(d)), (200, False))
curl("owner", "PATCH", "/api/integrations", {"events": ["comment", "status"]})
curl("owner", "POST", f"/api/assets/{A}/comments", {"versionId": V, "text": "Use <b>bold</b> & more"}); time.sleep(2.5)
sl = [g for g in GOT[n:] if g["path"].startswith("/slack")]; chk("slack gets a message", len(sl), 1)
t = J.loads(sl[0]["body"])["text"]
chk("it reads naturally, links the file and escapes markup", ("*Owner* commented on" in t, f"/asset/{A}|Logo.png>" in t, "&lt;b&gt;bold&lt;/b&gt; &amp; more" in t, "<b>" in t), (True, True, True, False))
chk("slack requests are not signed", "x-review-signature" in sl[0]["headers"], False)
chk("disconnect both", (curl("owner", "PATCH", "/api/integrations", {"slack": "", "webhook": ""})[1]["slack"], curl("owner", "GET", "/api/integrations")[1]["webhook"]), (None, None))
n = len(GOT); curl("owner", "POST", f"/api/assets/{A}/comments", {"versionId": V, "text": "after disconnect"}); time.sleep(1.2)
chk("nothing more is sent", len(GOT), n)
print(f"passed={h.passed} failed={h.failed}")
