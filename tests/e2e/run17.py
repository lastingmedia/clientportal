import sys, os; sys.path.insert(0, sys.argv[2]); os.environ["S"] = sys.argv[1]
from h import *
import h, time, subprocess, json, re, signal, shutil, threading, glob, gzip
APP = os.environ.get("APP_DIR", "/Users/johnpfaender/Documents/review-tool"); DATA = f"{S}/data-bk"; BK = f"{S}/backups"; MAIL = f"{S}/mail.jsonl"
def base_env(**extra):
    e = dict(os.environ); out = subprocess.run(["bash","-c",f"source {S}/appenv.sh; env"],capture_output=True,text=True).stdout
    e.update(dict(l.split("=",1) for l in out.splitlines() if "=" in l)); e["DATA_DIR"] = DATA; e.update(extra); return e
def health(): return int(subprocess.run(["curl","-s","-o","/dev/null","-w","%{http_code}",B+"/api/health"],capture_output=True,text=True).stdout or 0)
def start():
    subprocess.Popen(["npx","next","start","-p","3457"],cwd=APP,env=base_env(),stdout=open(f"{S}/app-bk.log","a"),stderr=subprocess.STDOUT)
    for _ in range(60):
        if health() == 200: return
        time.sleep(0.5)
def stop():
    for p in subprocess.run(["lsof","-ti","TCP:3457","-sTCP:LISTEN"],capture_output=True,text=True).stdout.split(): os.kill(int(p), signal.SIGTERM)
    for _ in range(30):
        if not subprocess.run(["lsof","-ti","TCP:3457","-sTCP:LISTEN"],capture_output=True,text=True).stdout.strip(): break
        time.sleep(0.3)
def mails(): return [json.loads(l) for l in open(MAIL).read().splitlines() if l.strip()]
def sign_in(email, jar):
    n = len(mails()); curl(None, "POST", "/api/auth/request", {"email": email})
    for _ in range(40):
        ms = [m for m in mails()[n:] if m["envelopeTo"] == [email] and "auth/verify" in m["text"]]
        if ms: break
        time.sleep(0.4)
    tok = re.findall(r"auth/verify\?token=([^&\s]+)", ms[-1]["text"])[-1]
    subprocess.run(["curl","-s","-o","/dev/null","-c",f"{S}/{jar}.jar","-X","POST",B+"/api/auth/verify","-H",f"Origin: {B}","-H","Content-Type: application/json","--data-binary",json.dumps({"token": tok})])
def node(args, extra=None):
    return subprocess.run(["node"]+args, cwd=APP, env=base_env(**(extra or {})), capture_output=True, text=True)
def counts(dbfile):
    js = "const D=require('better-sqlite3');const d=new D(process.argv[1],{readonly:true});console.log(JSON.stringify({comments:d.prepare('select count(*) n from comments').get().n,assets:d.prepare('select count(*) n from assets').get().n,ic:d.pragma('integrity_check',{simple:true})}))"
    return json.loads(subprocess.run(["node","-e",js,dbfile],cwd=APP,capture_output=True,text=True).stdout)
def bk(*a): 
    r = node(["scripts/backup.mjs", "--dir", BK, *a]); return r, (json.loads(r.stdout.strip().splitlines()[-1]) if r.stdout.strip() else None)

shutil.rmtree(DATA, ignore_errors=True); shutil.rmtree(BK, ignore_errors=True)
start(); sign_in("owner@example.test", "owner")
st, d = upload("owner", f"{S}/v1.png", "Backup subject.png"); A = d["id"]
vid = curl("owner","GET",f"/api/assets/{A}")[1]["versions"][0]["id"]
stop_load = threading.Event(); wrote = []; lat = []; errors = []
def load():
    i = 0
    while not stop_load.is_set():
        t = time.time(); st, _ = curl("owner","POST",f"/api/assets/{A}/comments",{"versionId":vid,"text":f"load {i}"}); lat.append(time.time()-t)
        (wrote if st == 201 else errors).append(st); i += 1
th = threading.Thread(target=load); th.start()

print("== online backups while the app is being written to")
time.sleep(1); results = []
for i in range(4):
    r, o = bk(); results.append((r, o)); time.sleep(1.1)
stop_load.set(); th.join()
chk("all 4 backups succeeded under write load", [r.returncode for r, _ in results], [0]*4)
chk("every backup passed integrity_check", [o["integrity"] for _, o in results], ["ok"]*4)
rows = [o["rows"]["comments"] for _, o in results]; chk("backups reflect a growing database (each snapshot >= the previous)", rows == sorted(rows) and rows[-1] > rows[0], True)
print(f"   comment rows per backup: {rows}; writer made {len(wrote)} writes, {len(errors)} errors")
chk("the app never errored on a write during backups", errors, [])
chk("app stayed responsive (worst write latency under 2s)", max(lat) < 2, True)
print(f"   worst write latency {max(lat)*1000:.0f}ms, median {sorted(lat)[len(lat)//2]*1000:.0f}ms")
chk("no snapshot has more rows than the live database", all(c <= counts(f"{DATA}/review.db")["comments"] for c in rows), True)
chk("backup files exist and are non-trivial", [os.path.getsize(o["file"]) > 10000 for _, o in results], [True]*4)

print("== retention")
for _ in range(3): bk("--keep", "3"); time.sleep(1.1)
chk("only the newest 3 are kept", len(glob.glob(f"{BK}/review-*.db")), 3)

print("== gzip")
r, o = bk("--gzip"); chk("gzip backup succeeds", [r.returncode, o["file"].endswith(".gz")], [0, True])
tmpdb = f"{S}/gz-check.db"; open(tmpdb,"wb").write(gzip.open(o["file"]).read()); chk("the .gz decompresses to a valid database", counts(tmpdb)["ic"], "ok")

print("== restore drill")
r, snap = bk("--keep", "20"); c1 = counts(snap["file"])
sign_in("r9@example.test", "r9") if False else None
for i in range(5): curl("owner","POST",f"/api/assets/{A}/comments",{"versionId":vid,"text":f"after the backup {i}"})
c2 = counts(f"{DATA}/review.db"); chk("live database moved on after the snapshot", c2["comments"] - c1["comments"], 5)
r = node(["scripts/restore.mjs", snap["file"]]); chk("refuses while an instance is running (digest lease held)", [r.returncode, "looks like it is running" in r.stderr], [1, True])
stop(); time.sleep(1)
r = node(["scripts/restore.mjs", snap["file"]]); print("  ", r.stdout.strip().splitlines()[0][:150])
chk("restore succeeds once the app is stopped", r.returncode, 0)
chk("database is exactly the snapshot (the 5 later comments are gone)", counts(f"{DATA}/review.db")["comments"], c1["comments"])
aside = glob.glob(f"{DATA}/review.db.pre-restore-*"); chk("previous database kept, not deleted", [len(aside), counts(aside[0])["comments"]], [1, c2["comments"]])
chk("stale -wal/-shm files removed", [os.path.exists(f"{DATA}/review.db-wal"), os.path.exists(f"{DATA}/review.db-shm")], [False, False])
start(); chk("app starts on the restored database", health(), 200)
chk("restored data is intact and served (sessions restored too)", curl("owner","GET","/api/assets")[0], 200)
chk("assets and comments readable", curl("owner","GET",f"/api/assets/{A}/comments?version={vid}")[1].__len__(), c1["comments"])
stop()

print("== a damaged backup is refused, and nothing is touched")
bad = f"{S}/damaged.db"; data = open(snap["file"],"rb").read(); open(bad,"wb").write(data[:len(data)//2] + b"\x00"*4096 + data[len(data)//2+4096:])
before = counts(f"{DATA}/review.db")
r = node(["scripts/restore.mjs", bad, "--force"]); chk("corrupted backup refused", [r.returncode, "not a valid backup" in r.stderr], [1, True])
chk("the current database is untouched", counts(f"{DATA}/review.db"), before)
open(f"{S}/notdb.db","w").write("hello"); r = node(["scripts/restore.mjs", f"{S}/notdb.db", "--force"]); chk("a random file is refused", r.returncode, 1)
r = node(["scripts/restore.mjs", f"{S}/missing.db"]); chk("missing file -> exit 2", r.returncode, 2)
r = node(["scripts/backup.mjs","--dir",BK], ) ; 
r = subprocess.run(["node","scripts/backup.mjs","--dir",BK],cwd=APP,env=base_env(DATA_DIR=f"{S}/nonexistent"),capture_output=True,text=True); chk("backup of a missing database -> exit 2", r.returncode, 2)
print(f"passed={h.passed} failed={h.failed}")
