import sys, os; sys.path.insert(0, sys.argv[2]); os.environ["S"] = sys.argv[1]
from h import *
import h, time, subprocess, json, re, signal, hashlib, glob, shutil
APP = os.environ.get("APP_DIR", "/Users/johnpfaender/Documents/review-tool"); DATA = f"{S}/data-s3"; MAIL = f"{S}/mail.jsonl"; S3DIR = f"{S}/s3data"
def sh(cmd, env=None, check=False):
    return subprocess.run(cmd, cwd=APP, env=env, capture_output=True, text=True)
def base_env(**extra):
    e = dict(os.environ); out = subprocess.run(["bash","-c",f"source {S}/appenv.sh; env"],capture_output=True,text=True).stdout
    e.update(dict(l.split("=",1) for l in out.splitlines() if "=" in l)); e["DATA_DIR"] = DATA; e["HEALTH_STORAGE_CACHE_SECONDS"] = "1"; e.pop("DIGEST_LEASE_SECONDS", None)
    e.update(extra); return e
S3ENV = dict(STORAGE="s3", S3_BUCKET="review-test", S3_ENDPOINT="http://127.0.0.1:4569", S3_FORCE_PATH_STYLE="1", S3_REGION="us-east-1", AWS_ACCESS_KEY_ID="S3RVER", AWS_SECRET_ACCESS_KEY="S3RVER")
app = None
def health(): 
    r = subprocess.run(["curl","-s","-o","/dev/null","-w","%{http_code}",B+"/api/health"],capture_output=True,text=True).stdout; return int(r or 0)
def start(**extra):
    global app; log = open(f"{S}/app-s3.log","a")
    app = subprocess.Popen(["npx","next","start","-p","3457"],cwd=APP,env=base_env(**extra),stdout=log,stderr=subprocess.STDOUT)
    for _ in range(60):
        if health() in (200, 503): return
        time.sleep(0.5)
def stop():
    pids = subprocess.run(["lsof","-ti","TCP:3457","-sTCP:LISTEN"],capture_output=True,text=True).stdout.split()
    for p in pids: os.kill(int(p), signal.SIGTERM)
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
sha = lambda b: hashlib.sha256(b).hexdigest()
bucket_files = lambda: sorted(os.path.basename(p)[:-len("._S3rver_object")] for p in glob.glob(f"{S3DIR}/review-test/uploads/*._S3rver_object"))
local_files = lambda: sorted(f for f in os.listdir(f"{DATA}/uploads")) if os.path.isdir(f"{DATA}/uploads") else []

shutil.rmtree(DATA, ignore_errors=True); shutil.rmtree(S3DIR, ignore_errors=True); os.makedirs(S3DIR)
print("== phase 1: local storage (the default)")
start(); sign_in("owner@example.test", "owner")
orig = {}
for key, path, name in [("img", "v1.png", "Local image.png"), ("pdf", "v1.pdf", "Local doc.pdf"), ("big", "big.png", "Local big.png")]:
    st, d = upload("owner", f"{S}/{path}", name); assert st == 201, d; orig[key] = dict(id=d["id"], bytes=open(f"{S}/{path}","rb").read())
vP = curl("owner","GET",f"/api/assets/{orig['pdf']['id']}")[1]["versions"][0]["file_name"]
curl("owner","POST",f"/api/assets/{orig['pdf']['id']}/thumbnail",form={"version":"1"},files={"file":(f"{S}/thumb.jpg","t.jpg","image/jpeg")})
for k in orig: orig[k]["file"] = curl("owner","GET",f"/api/assets/{orig[k]['id']}")[1]["versions"][0]["file_name"]
lf = local_files(); print("   local files:", len(lf))
chk("uploads + thumbnails written locally (3 originals + 3 thumbs)", len(lf), 6)
chk("no half-written temp files left behind (atomic writes)", [f for f in lf if f.endswith(".tmp")], [])
chk("health is green", health(), 200)
stop()

print("== phase 2: migrate to S3")
sh(["node","-e",""])  # noop warmup
p = subprocess.Popen(["node", f"{S}/s3server.cjs", S3DIR], stdout=open(f"{S}/s3.log","w"), stderr=subprocess.STDOUT); time.sleep(2)
env = base_env(**S3ENV)
r = sh(["node","scripts/storage-migrate.mjs","--dry-run"], env=env); print("  ", r.stdout.strip().replace("\n","\n   "))
chk("dry run reports what it would copy and copies nothing", [r.returncode, "would copy 6" in r.stdout, bucket_files()], [0, True, []])
r = sh(["node","scripts/storage-migrate.mjs"], env=env); print("  ", r.stdout.strip().replace("\n","\n   "))
chk("migration copies and verifies all 6", [r.returncode, "copied 6" in r.stdout, "failed 0" in r.stdout], [0, True, True])
chk("the bucket now holds exactly the local files", bucket_files(), lf)
r = sh(["node","scripts/storage-migrate.mjs"], env=env)
chk("re-running is idempotent (everything already there)", [r.returncode, "copied 0" in r.stdout, "already there 6" in r.stdout], [0, True, True])
chk("the migration never deletes local files", local_files(), lf)
r = sh(["node","scripts/storage-migrate.mjs"], env={**env, "S3_BUCKET": ""}); chk("missing S3_BUCKET -> clear error, exit 2", r.returncode, 2)

print("== phase 3: serve everything from S3 (local copies removed to prove it)")
shutil.rmtree(f"{DATA}/uploads")
start(**S3ENV)
chk("health green with S3 reachable", health(), 200)
chk("config validation accepted STORAGE=s3 (no startup refusal logged since this start)", "refusing to start" in open(f"{S}/app-s3.log").read(), False)
sign_in("owner@example.test", "owner")
for k in orig:
    st, hdr, data = curl("owner","GET",f"/api/files/{orig[k]['file']}",raw=True)
    chk(f"{k}: served from S3, byte-identical to the original", [st, sha(data) == sha(orig[k]["bytes"])], [200, True])
st, hdr, data = curl("owner","GET",f"/api/files/{orig['pdf']['file']}",raw=True)
chk("PDF still served as attachment via S3", [hdr.get("content-type"), hdr.get("content-disposition")], ["application/pdf", "attachment"])
items = {i["name"]: i for i in listing("owner")[1]["items"]}
chk("existing PDF thumbnail comes from S3", curl("owner","GET",f"/api/files/{items['Local doc.pdf']['thumb']}",raw=True)[0], 200)
chk("access control is unchanged with S3 (unauthenticated -> 401)", curl(None,"GET",f"/api/files/{orig['img']['file']}")[0], 401)
chk("traversal-style names are still refused", curl("owner","GET","/api/files/..%2F..%2Fetc%2Fpasswd")[0], 404)
chk("a missing object is a clean 404", curl("owner","GET","/api/files/"+"0"*8+"-0000-0000-0000-"+"0"*12+".png")[0], 404)

print("== phase 4: new work goes to S3, not the disk")
before = bucket_files()
st, d = upload("owner", f"{S}/alpha.png", "Fresh.png"); chk("upload succeeds", st, 201)
after = bucket_files(); new = sorted(set(after) - set(before)); chk("original + thumbnail landed in the bucket", [len(new), sum(".thumb." in n for n in new)], [2, 1])
chk("nothing was written to the local uploads directory", local_files(), [])
st, d2 = upload("owner", f"{S}/v2.pdf", "Fresh doc.pdf"); pf = curl("owner","GET",f"/api/assets/{d2['id']}")[1]["versions"][0]
b1 = bucket_files()
curl("owner","POST",f"/api/assets/{d2['id']}/thumbnail",form={"version":"1"},files={"file":(f"{S}/thumb.jpg","t.jpg","image/jpeg")}); b2 = bucket_files()
curl("owner","POST",f"/api/assets/{d2['id']}/thumbnail",form={"version":"1"},files={"file":(f"{S}/big.png","t.png","image/png")}); b3 = bucket_files()
chk("replacing a thumbnail adds the new object and deletes the old one", [len(b3) - len(b2), len(set(b2) - set(b3)), len(set(b3) - set(b2))], [0, 1, 1])
vid = [v for v in [orig["img"]] ][0]
db = lambda sql: json.loads(subprocess.run(["node","-e","const D=require('better-sqlite3');const d=new D(process.argv[2]+'/review.db');console.log(JSON.stringify(d.prepare(process.argv[1]).all()))",sql,DATA],cwd=APP,capture_output=True,text=True).stdout)
db_run = lambda sql: subprocess.run(["node","-e","const D=require('better-sqlite3');new D(process.argv[2]+'/review.db').prepare(process.argv[1]).run()",sql,DATA],cwd=APP)
db_run("update versions set thumb=NULL where file_name like '%.png' and thumb is not null")
n_null = db("select count(*) n from versions where thumb is null and mime!='application/pdf'")[0]["n"]
st, d = curl("owner","POST","/api/thumbs/backfill"); print("   backfill:", d)
chk("backfill reads originals FROM S3 and writes thumbnails back", [d["made"], d["remaining"], d.get("errors")], [n_null, 0, 0])

print("== phase 5: storage outage")
bucket_before = len(bucket_files()); assets_before = listing("owner")[1]["total"]
p.terminate(); p.wait(); time.sleep(1.5)
st, hdr, data = curl("owner","GET",f"/api/files/{orig['img']['file']}",raw=True)
chk("reading while S3 is down -> 503 with a plain message (not a 500 / stack trace)", [st, b"unavailable" in data, b"at " in data], [503, True, False])
st, d = upload("owner", f"{S}/alpha.png", "During outage.png")
chk("uploading while S3 is down -> 503", st, 503)
chk("...and no asset/version row was created", listing("owner")[1]["total"], assets_before)
st, d = curl("owner","POST",f"/api/assets/{d2['id']}/thumbnail",form={"version":"1"},files={"file":(f"{S}/thumb.jpg","t.jpg","image/jpeg")}); chk("thumbnail write while down -> 503", st, 503)
time.sleep(1.5); chk("health reports 503 so the orchestrator can pull this instance", health(), 503)
chk("sign-in and the list (database-only) keep working", [curl("owner","GET","/api/assets")[0], curl(None,"GET","/login",raw=True)[0]], [200, 200])
logs = open(f"{S}/app-s3.log").read(); errs = [json.loads(l) for l in logs.splitlines() if l.startswith("{") and "storage" in l and '"level":"error"' in l]
chk("failures logged as structured errors", len(errs) >= 2, True)
chk("credentials never logged", "S3RVER" in logs, False)
p = subprocess.Popen(["node", f"{S}/s3server.cjs", S3DIR], stdout=open(f"{S}/s3.log","a"), stderr=subprocess.STDOUT); time.sleep(2.5)
chk("health recovers when S3 returns", health(), 200)
chk("reads work again", curl("owner","GET",f"/api/files/{orig['img']['file']}",raw=True)[0], 200)
stop(); p.terminate()
print(f"passed={h.passed} failed={h.failed}")
