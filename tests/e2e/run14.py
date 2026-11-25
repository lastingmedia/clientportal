import sys, os; sys.path.insert(0, sys.argv[2]); os.environ["S"] = sys.argv[1]
from h import *
import h, time, subprocess, json, re
MAIL = f"{S}/mail.jsonl"
D2 = f"{S}/data-e2e"
def mails(): return [json.loads(l) for l in open(MAIL).read().splitlines() if l.strip()]
def wait_mail(pred, timeout=25):
    t0 = time.time()
    while time.time() - t0 < timeout:
        for m in mails():
            if pred(m): return m
        time.sleep(0.4)
    return None
def link_token(m): return re.findall(r"auth/verify\?token=([^&\s]+)", m["text"])[-1]
def sign_in(email, jar):
    n = len(mails()); curl(None, "POST", "/api/auth/request", {"email": email})
    m = wait_mail(lambda m: m["envelopeTo"] == [email] and "auth/verify" in m["text"] and mails().index(m) >= n, 15)
    assert m, f"no sign-in mail for {email}"
    subprocess.run(["curl","-s","-o","/dev/null","-c",f"{S}/{jar}.jar","-X","POST",B+"/api/auth/verify","-H",f"Origin: {B}","-H","Content-Type: application/json","--data-binary",json.dumps({"token": link_token(m)})])
    return m
def dbq(sql, *p):
    js = "const D=require('better-sqlite3');const d=new D(process.argv[3]+'/review.db');console.log(JSON.stringify(d.prepare(process.argv[1]).all(...JSON.parse(process.argv[2]))))"
    return json.loads(subprocess.run(["node","-e",js,sql,json.dumps(list(p)),D2],cwd=os.environ.get("APP_DIR", "/Users/johnpfaender/Documents/review-tool"),capture_output=True,text=True).stdout)

print("== sign-in email over authenticated STARTTLS SMTP")
m = sign_in("owner@example.test", "owner")
chk("delivered encrypted", m["secure"], True); chk("sender authenticated to the server", m["authenticated"], True)
chk("From is the configured MAIL_FROM", bool(re.match(r'^"?Review"? <no-reply@example.test>$', m["from"])), True)
chk("link uses APP_URL", f"{B}/auth/verify?token=" in m["text"], True)
chk("auto-responders told to stay quiet", m["headers"].get("auto-submitted"), "auto-generated")
chk("owner is signed in", curl("owner", "GET", "/api/assets")[0], 200)

print("== invite + digest over SMTP, via the background worker")
st, d = upload("owner", f"{S}/v1.png", "E2E poster.png"); A = d["id"]
curl("owner", "POST", "/api/shares", {"name": "E2E", "assetIds": [A], "emails": ["r1@example.test"]})
inv = wait_mail(lambda m: m["envelopeTo"] == ["r1@example.test"] and "invited you" in m["text"])
chk("invite email delivered", bool(inv), True); chk("invite links to the share page", bool(inv and f"{B}/share/" in inv["text"]), True)
sign_in("r1@example.test", "r1")
curl("r1", "PUT", "/api/me/notifications", {"frequency": "instant"})
vid = curl("owner", "GET", f"/api/assets/{A}")[1]["versions"][0]["id"]
t0 = time.time(); curl("owner", "POST", f"/api/assets/{A}/comments", {"versionId": vid, "text": "worker delivered this"})
dg = wait_mail(lambda m: m["envelopeTo"] == ["r1@example.test"] and "worker delivered this" in m["text"], 30)
chk("digest arrived with no manual trigger", bool(dg), True)
print(f"   (arrived {time.time()-t0:.1f}s after the comment; tick is 5 s)")
chk("digest was encrypted + authenticated", [dg["secure"], dg["authenticated"]] if dg else None, [True, True])
chk("one-click unsubscribe headers on the wire", bool(dg and "List-Unsubscribe-Post: List-Unsubscribe=One-Click" in dg.get("rawHeaders", "") and "List-Unsubscribe:" in dg.get("rawHeaders", "")), True)
chk("digest links point at APP_URL", bool(dg and f"{B}/asset/{A}" in dg["text"]), True)
print("== structured logs")
lines = [l for l in open(f"{S}/app.log").read().splitlines() if l.startswith("{")]
chk("log lines are JSON with level and msg", all(("level" in json.loads(l) and "msg" in json.loads(l)) for l in lines), True)
raw = open(f"{S}/app.log").read()
chk("SMTP password never logged", "s3cret" in raw, False)
chk("no sign-in token ever logged", any(tok in raw for tok in re.findall(r"token=([A-Za-z0-9_-]{30,})", json.dumps(mails()))), False)
chk("worker leadership is logged", any("now the leader" in l for l in lines), True)
chk("this process holds the lease in the DB", len(dbq("select holder from leases where name='digest-worker' and expires_at > ?", int(time.time()*1000))), 1)

print("== rate limiting behind a trusted proxy (TRUST_PROXY=1)")
def req(email, xff): 
    cmd = ["curl","-s","-o","/dev/null","-w","%{http_code}","-X","POST",B+"/api/auth/request","-H",f"Origin: {B}","-H","Content-Type: application/json","-H",f"X-Forwarded-For: {xff}","--data-binary",json.dumps({"email":email})]
    return int(subprocess.run(cmd,capture_output=True,text=True).stdout)
codes = [req(f"nobody{i}@example.test", "203.0.113.50") for i in range(22)]
chk("first 20 requests from one IP pass", codes[:20], [200]*20); chk("21st and 22nd from that IP are blocked", codes[20:], [429, 429])
chk("a different IP is unaffected", req("someone@example.test", "203.0.113.51"), 200)
spoof = [req(f"spoof{i}@example.test", f"198.51.100.{i}, 203.0.113.50") for i in range(3)]
chk("forged leftmost X-Forwarded-For entries cannot dodge the limit (proxy's entry counts)", spoof, [429, 429, 429])
per = [req("victim@example.test", f"203.0.113.{60+i}") for i in range(7)]
chk("per-address limit: 5 allowed, then blocked, from different IPs", per, [200]*5 + [429, 429])
chk("blocked responses never reveal whether the address is eligible", curl(None, "POST", "/api/auth/request", {"email": "victim@example.test"})[1]["error"].startswith("Too many"), True)
chk("limit state lives in the DB (survives a restart, shared by processes)", dbq("select count(*) n from rate_limits")[0]["n"] > 20, True)

print("== mail server outage and recovery")
subprocess.run(["pkill", "-f", "smtp-sink"]); time.sleep(1)
st, d = curl(None, "POST", "/api/auth/request", {"email": "owner@example.test"}, ) if False else (None, None)
n = len(mails()); curl("owner", "POST", f"/api/assets/{A}/comments", {"versionId": vid, "text": "sent while mail is down"})
time.sleep(14)
row = dbq("select attempts, outcome, claimed_at from notifications where snippet like '%while mail is down%' and recipient='r1@example.test'")[0]
chk("failed sends are retried, not lost (attempts increment, still pending)", [row["attempts"] >= 1, row["outcome"]], [True, None])
chk("claim released after failure so a retry can proceed", row["claimed_at"], None)
chk("API requests still work while mail is down", curl("owner", "GET", "/api/assets")[0], 200)
chk("health stays green (mail outage is not a reason to be pulled from rotation)", curl(None, "GET", "/api/health")[0], 200)
errs = [json.loads(l) for l in open(f"{S}/app.log").read().splitlines() if l.startswith("{") and '"digest mail failed"' in l]
chk("failure logged as structured error with the recipient", bool(errs and errs[-1].get("recipient") == "r1@example.test" and errs[-1]["level"] == "error"), True)
chk("...without leaking credentials", "s3cret" in json.dumps(errs), False)
subprocess.Popen(["node","scripts/smtp-sink.mjs","2525","--tls",f"{S}/tls/key.pem",f"{S}/tls/cert.pem","--auth","mailer:s3cret","--out",MAIL],cwd=os.environ.get("APP_DIR", "/Users/johnpfaender/Documents/review-tool"),stdout=open(f"{S}/sink.log","a"),stderr=subprocess.STDOUT)
dg2 = wait_mail(lambda m: m["envelopeTo"] == ["r1@example.test"] and "sent while mail is down" in m["text"], 40)
chk("after the mail server returns, the pending notification is delivered", bool(dg2), True)
chk("...exactly once", sum("sent while mail is down" in m["text"] for m in mails()), 1)
print(f"passed={h.passed} failed={h.failed}")
