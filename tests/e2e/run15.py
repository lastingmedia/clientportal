import sys, os; sys.path.insert(0, sys.argv[2]); os.environ["S"] = sys.argv[1]
from h import *
import h, time, subprocess, json, re, threading, signal
MAIL = f"{S}/mail.jsonl"; D2 = f"{S}/data-e2e"; P1, P2 = 3457, 3458
SECRET = "0123456789abcdef0123456789abcdef"
def mails(): return [json.loads(l) for l in open(MAIL).read().splitlines() if l.strip()]
def dbq(sql, *p, write=False):
    js = "const D=require('better-sqlite3');const d=new D(process.argv[3]+'/review.db');const s=d.prepare(process.argv[1]);const p=JSON.parse(process.argv[2]);console.log(JSON.stringify(s.reader?s.all(...p):s.run(...p)))"
    return json.loads(subprocess.run(["node","-e",js,sql,json.dumps(list(p)),D2],cwd=os.environ.get("APP_DIR", "/Users/johnpfaender/Documents/review-tool"),capture_output=True,text=True).stdout)
def logtxt(port): return open(f"{S}/app{1 if port==P1 else 2}.log").read()
def leaders(): return [p for p in (P1, P2) if "now the leader" in logtxt(p)]
def lease(): r = dbq("select holder, expires_at from leases where name='digest-worker'"); return r[0] if r else None
def cron(port): return subprocess.run(["curl","-s","-XPOST",f"http://localhost:{port}/api/cron/digest","-H",f"Authorization: Bearer {SECRET}"],capture_output=True,text=True).stdout
def req(port, email): return int(subprocess.run(["curl","-s","-o","/dev/null","-w","%{http_code}","-X","POST",f"http://localhost:{port}/api/auth/request","-H",f"Origin: {B}","-H","Content-Type: application/json","-H","X-Forwarded-For: 192.0.2.77","--data-binary",json.dumps({"email":email})],capture_output=True,text=True).stdout)
def pid(port): return int(subprocess.run(["lsof","-ti",f"TCP:{port}","-sTCP:LISTEN"],capture_output=True,text=True).stdout.split()[0])
def wait(cond, secs, step=0.5):
    t0 = time.time()
    while time.time() - t0 < secs:
        if cond(): return time.time() - t0
        time.sleep(step)
    return None

print("== exactly one leader among two processes")
time.sleep(12)
L = leaders(); chk("only ONE process became the digest leader", len(L), 1)
lh = lease(); chk("a single lease row exists, unexpired", bool(lh and lh["expires_at"] > time.time()*1000), True)
leader = L[0]; follower = P2 if leader == P1 else P1
print(f"   leader=:{leader}  follower=:{follower}  holder={lh['holder']}")
chk("lease holder embeds the leader's pid", str(pid(leader)) in lh["holder"], True)

print("== no duplicate emails under concurrent runs on both processes")
# 40 reviewers, all 'instant'
emails = [f"mp{i:02d}@example.test" for i in range(40)]
A = curl("owner", "GET", "/api/assets")[1]["items"][0]["id"]
vid = curl("owner", "GET", f"/api/assets/{A}")[1]["versions"][0]["id"]
sid = curl("owner", "GET", f"/api/shares?asset={A}")[1][0]["id"]
curl("owner", "PATCH", f"/api/shares/{sid}", {"addEmails": emails})
for e in emails: dbq("insert into notification_prefs (email, frequency) values (?, 'instant') on conflict(email) do update set frequency='instant'", e)
time.sleep(3)  # let invite mail settle
n0 = len(mails())
curl("owner", "POST", f"/api/assets/{A}/comments", {"versionId": vid, "text": "multi-proc marker"})
chk("event fanned out to all 40 (+ existing reviewers)", dbq("select count(*) n from notifications where snippet='multi-proc marker' and recipient like 'mp%'")[0]["n"], 40)
threads = [threading.Thread(target=cron, args=(p,)) for _ in range(8) for p in (P1, P2)]
[t.start() for t in threads]; [t.join() for t in threads]
time.sleep(8)
got = [m for m in mails() if "multi-proc marker" in m["text"] and m["envelopeTo"][0].startswith("mp")]
per = {}
for m in got: per[m["envelopeTo"][0]] = per.get(m["envelopeTo"][0], 0) + 1
chk("all 40 reviewers got the digest", len(per), 40)
chk("every one got it EXACTLY once (16 concurrent runs + both workers racing)", sorted(set(per.values())), [1])
chk("all rows marked sent", dbq("select count(*) n from notifications where snippet='multi-proc marker' and sent_at is null")[0]["n"], 0)
chk("no SQLITE_BUSY / 'database is locked' in either process", ("SQLITE_BUSY" in logtxt(P1) + logtxt(P2)) or ("database is locked" in logtxt(P1) + logtxt(P2)), False)

print("== one rate limit shared by both processes")
codes = [req(P1 if i % 2 == 0 else P2, "shared-limit@example.test") for i in range(10)]
chk("5 allowed in total (not 5 per process), then blocked", codes, [200]*5 + [429]*5)

print("== stale and fresh claims")
now = int(time.time()*1000)
dbq("insert into notification_prefs (email, frequency) values ('rf@example.test','instant') on conflict(email) do update set frequency='instant'")
curl("owner", "PATCH", f"/api/shares/{sid}", {"addEmails": ["rf@example.test"]})
ins = "insert into notifications (recipient, asset_id, type, actor, snippet, created_at, claimed_at, claimed_by) values ('rf@example.test', ?, 'comment', 'owner@example.test', ?, ?, ?, ?)"
dbq(ins, A, "FRESH-CLAIM", now - 60000, now, "other-instance")          # another process is sending it right now
dbq(ins, A, "STALE-CLAIM", now - 60000, now - 6*60000, "dead-instance") # a crashed process claimed it 6 minutes ago
cron(P1); cron(P2); time.sleep(2)
rf = lambda tag: [m for m in mails() if m["envelopeTo"] == ["rf@example.test"] and tag in m["text"]]
chk("a stale claim (crashed sender) is picked up and delivered", len(rf("STALE-CLAIM")), 1)
chk("a fresh claim (someone is mid-send) is left alone", len(rf("FRESH-CLAIM")), 0)
dbq("update notifications set claimed_at = ? where snippet='FRESH-CLAIM'", now - 6*60000)
cron(P1); time.sleep(2)
chk("once that claim goes stale it is delivered too, exactly once", len(rf("FRESH-CLAIM")), 1)

print("== graceful failover (SIGTERM)")
t0 = time.time(); os.kill(pid(leader), signal.SIGTERM)
gone = wait(lambda: lease() is None or str(pid(follower)) in (lease() or {}).get("holder", ""), 8)
chk("lease handed over immediately on shutdown (released, not left to expire)", gone is not None and gone < 8, True)
took = wait(lambda: lease() and str(pid(follower)) in lease()["holder"], 15)
chk("the other process takes leadership within a tick or two", took is not None and took < 12, True)
print(f"   takeover in {time.time()-t0:.1f}s after SIGTERM")
chk("the old leader logged an orderly shutdown", "received SIGTERM" in logtxt(leader), True)

print("== crash failover (SIGKILL: no chance to release the lease)")
# bring the stopped process back as a follower, then kill the CURRENT leader hard
env = dict(os.environ, **{k: v for k, v in (l.replace("export ","").split("=",1) for l in []) }) 
envs = subprocess.run(["bash","-c",f"source {S}/appenv.sh; export DIGEST_LEASE_SECONDS=10; env"],capture_output=True,text=True).stdout
envd = dict(l.split("=",1) for l in envs.splitlines() if "=" in l); envd["PORT"] = str(leader)
subprocess.Popen(["npx","next","start","-p",str(leader)],cwd=os.environ.get("APP_DIR", "/Users/johnpfaender/Documents/review-tool"),env=envd,stdout=open(f"{S}/app{1 if leader==P1 else 2}.log","a"),stderr=subprocess.STDOUT)
wait(lambda: subprocess.run(["curl","-s","-o","/dev/null","-w","%{http_code}",f"http://localhost:{leader}/api/health"],capture_output=True,text=True).stdout == "200", 30)
cur = follower; other = leader
chk("restarted process is a follower (lease already held)", str(pid(other)) not in lease()["holder"], True)
os.kill(pid(cur), signal.SIGKILL)
t0 = time.time()
curl("owner", "POST", f"/api/assets/{A}/comments", {"versionId": vid, "text": "written during the leaderless gap"})
chk("lease is NOT released by a hard kill (it must expire)", bool(lease()), True)
took = wait(lambda: lease() and str(pid(other)) in lease()["holder"], 40)
chk("after the lease expires (~10 s) the survivor takes over", took is not None, True)
print(f"   takeover {time.time()-t0:.1f}s after SIGKILL (lease ttl 10s, tick 5s)")
chk("takeover was not instant (the lease really had to expire)", took is not None and took > 3, True)
d = wait(lambda: any("leaderless gap" in m["text"] for m in mails()), 20)
chk("work created during the gap was delivered after takeover", d is not None, True)
chk("...exactly once", sum("leaderless gap" in m["text"] and m["envelopeTo"] == ["r1@example.test"] for m in mails()), 1)
print(f"passed={h.passed} failed={h.failed}")
