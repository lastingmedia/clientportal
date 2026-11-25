import sys, os; sys.path.insert(0, sys.argv[2]); os.environ["S"] = sys.argv[1]
from h import *
import h, time, subprocess, json, re, signal
R = f"{S}/standalone-run"; DATA = f"{S}/data-sa"; MAIL = f"{S}/mail.jsonl"
def mails(): return [json.loads(l) for l in open(MAIL).read().splitlines() if l.strip()]
def sign_in(email, jar):
    n = len(mails()); curl(None, "POST", "/api/auth/request", {"email": email})
    for _ in range(40):
        ms = [m for m in mails()[n:] if m["envelopeTo"] == [email] and "auth/verify" in m["text"]]
        if ms: break
        time.sleep(0.4)
    tok = re.findall(r"auth/verify\?token=([^&\s]+)", ms[-1]["text"])[-1]
    subprocess.run(["curl","-s","-o","/dev/null","-c",f"{S}/{jar}.jar","-X","POST",B+"/api/auth/verify","-H",f"Origin: {B}","-H","Content-Type: application/json","--data-binary",json.dumps({"token": tok})])
def run(args, env=None):
    e = dict(os.environ); out = subprocess.run(["bash","-c",f"source {S}/appenv.sh; env"],capture_output=True,text=True).stdout
    e.update(dict(l.split("=",1) for l in out.splitlines() if "=" in l)); e["DATA_DIR"] = DATA; e.update(env or {})
    return subprocess.run(args, cwd=R, env=e, capture_output=True, text=True)

print("== the standalone bundle works end to end")
chk("health", curl(None,"GET","/api/health")[0], 200)
chk("sign-in email delivered over TLS+auth SMTP", (sign_in("owner@example.test","owner"), curl("owner","GET","/api/assets")[0])[1], 200)
st, d = upload("owner", f"{S}/v1.png", "SA image.png"); chk("image upload (sharp native module works)", st, 201)
chk("...thumbnail created by sharp", bool([i for i in listing("owner")[1]["items"] if i["name"]=="SA image.png"][0]["thumb"]), True)
st, d = upload("owner", f"{S}/v1.pdf", "SA doc.pdf"); chk("PDF upload (pdf-lib parses it server-side)", [st, curl("owner","GET",f"/api/assets/{d['id']}")[1]["versions"][0]["pages"]], [201, 3])
fn = curl("owner","GET",f"/api/assets/{d['id']}")[1]["versions"][0]["file_name"]
st, hdr, data = curl("owner","GET",f"/api/files/{fn}",raw=True); chk("PDF served as an attachment", [st, hdr.get("content-disposition")], [200, "attachment"])
chk("pdf.js worker served from the bundle's public/ dir", curl(None,"GET","/pdfjs/pdf.worker.min.mjs",raw=True)[0], 200)
chk("pdf.js character maps and fonts present", [curl(None,"GET","/pdfjs/standard_fonts/FoxitFixed.pfb",raw=True)[0], curl(None,"GET","/pdfjs/cmaps/Adobe-Japan1-UCS2.bcmap",raw=True)[0]], [200, 200])
st, hdr, _ = curl(None,"GET","/login",raw=True); chk("middleware active: CSP with nonce", "nonce-" in hdr.get("content-security-policy",""), True)
chk("static JS chunks are served", curl(None,"GET","/_next/static/chunks/" + os.listdir(f"{R}/.next/static/chunks")[0],raw=True)[0], 200)
lines = open(f"{S}/app-sa.log").read(); chk("production config validation ran (no refusal logged)", "refusing to start" in lines, False)
chk("worker started and took the lease (instrumentation hook ran)", "now the leader" in lines, True)
chk("PDF thumbnail can be attached through the API (re-encoded server-side)", curl("owner","POST",f"/api/assets/{d['id']}/thumbnail",form={"version":"1"},files={"file":(f"{S}/thumb.jpg","t.jpg","image/jpeg")})[0], 200)

print("== the ops scripts run from inside the bundle (using its traced node_modules)")
r = run(["node","scripts/backup.mjs","--dir",f"{S}/bk-sa"]); o = json.loads(r.stdout.strip().splitlines()[-1]) if r.stdout.strip() else {}
chk("backup works against the live database", [r.returncode, o.get("integrity"), o.get("rows",{}).get("assets")], [0, "ok", 2])
r = run(["node","scripts/mail-test.mjs"], {"NODE_EXTRA_CA_CERTS": f"{S}/tls/cert.pem"}); chk("mail:test works from the bundle", [r.returncode, "Result: OK" in r.stdout], [0, True])
r = run(["node","scripts/storage-migrate.mjs","--dry-run"], {"S3_BUCKET": "x", "S3_ENDPOINT": "http://127.0.0.1:1"}); chk("storage:migrate starts (dry-run lists files; the bucket check fails cleanly)", "files in" in r.stdout, True)

print("== graceful shutdown")
pid = int(subprocess.run(["lsof","-ti","TCP:3457","-sTCP:LISTEN"],capture_output=True,text=True).stdout.split()[0])
os.kill(pid, signal.SIGTERM); time.sleep(2.5)
chk("process exited on SIGTERM", subprocess.run(["lsof","-ti","TCP:3457","-sTCP:LISTEN"],capture_output=True,text=True).stdout.strip(), "")
chk("shutdown logged", "received SIGTERM" in open(f"{S}/app-sa.log").read(), True)
db = lambda sql: json.loads(subprocess.run(["node","-e","const D=require('better-sqlite3');const d=new D(process.argv[2]+'/review.db');console.log(JSON.stringify(d.prepare(process.argv[1]).all()))",sql,DATA],cwd=os.environ.get("APP_DIR", "/Users/johnpfaender/Documents/review-tool"),capture_output=True,text=True).stdout)
chk("digest lease released on shutdown", db("select count(*) n from leases")[0]["n"], 0)
chk("WAL checkpointed on shutdown (no leftover -wal content)", os.path.getsize(f"{DATA}/review.db-wal") if os.path.exists(f"{DATA}/review.db-wal") else 0, 0)
print(f"passed={h.passed} failed={h.failed}")
