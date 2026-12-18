import json, subprocess, sys, os, re, time, tempfile
S = os.environ["S"]; B = os.environ.get("BASE", "http://localhost:3457")
# Keep database and file assertions pointed at the same disposable instance as the HTTP server.
# DATA_DIR is preferred; S/data matches the scratch layout used by the suite README.
D = os.environ.get("DATA_DIR") or os.path.join(S, "data")
PROJECT = os.environ.get("APP_DIR") or os.getcwd()
passed = failed = 0
def chk(label, got, want, detail=""):
    global passed, failed
    ok = got == want; passed += ok; failed += (not ok)
    print(("PASS  " if ok else "FAIL  ") + label + (f"  (got {got!r})" if ok else f"  (got {got!r}, want {want!r}) {detail}"))
def curl(jar, method, path, body=None, files=None, form=None, origin=True, raw=False):
    cmd = ["curl", "-s", "-D", "-", "-o", "-", "-X", method, B + path]
    if jar: cmd += ["-b", f"{S}/{jar}.jar"]
    if origin: cmd += ["-H", f"Origin: {B}"]
    if body is not None: cmd += ["-H", "Content-Type: application/json", "--data-binary", json.dumps(body)]
    for k, v in (form or {}).items(): cmd += ["-F", f"{k}={v}"]
    for k, (path_, name, typ) in (files or {}).items(): cmd += ["-F", f"{k}=@{path_};filename={name}" + (f";type={typ}" if typ else "")]
    out = subprocess.run(cmd, capture_output=True).stdout
    head, _, data = out.partition(b"\r\n\r\n")
    while head.startswith(b"HTTP/1.1 100"):  # skip curl's "100 Continue" interim response on big uploads
        head, _, data = data.partition(b"\r\n\r\n")
    status = int(head.split(b" ", 2)[1]); hdr = {}
    for line in head.split(b"\r\n")[1:]:
        if b":" in line: k, _, v = line.partition(b":"); hdr[k.decode().lower()] = v.decode().strip()
    if raw: return status, hdr, data
    try: return status, json.loads(data)
    except Exception: return status, data.decode(errors="replace")
PW = "Test-pass-12345"
def sign_in(email, jar):
    # accounts use email + password. Try the password first; otherwise take the emailed set-password link.
    jarp = f"{S}/{jar}.jar"
    r = subprocess.run(["curl", "-s", "-o", "/dev/null", "-w", "%{http_code}", "-c", jarp, "-X", "POST", B + "/api/auth/login", "-H", f"Origin: {B}", "-H", "Content-Type: application/json", "--data-binary", json.dumps({"email": email, "password": PW})], capture_output=True).stdout.decode()
    if r == "200": return
    log = lambda: open(f"{S}/{os.environ.get('SRVLOG', 'srv.log')}").read()
    n0 = log().count("auth/verify?token")
    curl(None, "POST", "/api/auth/request", {"email": email})
    for _ in range(20):
        time.sleep(0.3)
        if log().count("auth/verify?token") > n0: break
    tok = re.findall(r"auth/verify\?token=([^&\s]+)", log())[-1]
    subprocess.run(["curl", "-s", "-o", "/dev/null", "-c", jarp, "-X", "POST", B + "/api/auth/verify", "-H", f"Origin: {B}", "-H", "Content-Type: application/json", "--data-binary", json.dumps({"token": tok, "password": PW})])
def db(sql, *params):
    js = "const D=require('better-sqlite3');const d=new D((process.env.DATA_DIR||'data')+'/review.db');d.pragma('foreign_keys=ON');const s=d.prepare(process.argv[1]);const p=JSON.parse(process.argv[2]);console.log(JSON.stringify(/^\\s*select/i.test(process.argv[1])?s.all(...p):s.run(...p)))"
    return json.loads(subprocess.run(["node", "-e", js, sql, json.dumps(list(params))], cwd=PROJECT, capture_output=True, text=True).stdout)
def meta(path):
    js = "require('sharp')(process.argv[1]).metadata().then(m=>console.log(JSON.stringify({w:m.width,h:m.height,f:m.format,a:m.hasAlpha}))).catch(e=>console.log('null'))"
    return json.loads(subprocess.run(["node", "-e", js, path], cwd=PROJECT, capture_output=True, text=True).stdout or "null")
def upload(jar, path, name, asset=None, typ=None):
    return curl(jar, "POST", "/api/assets", files={"file": (path, name, typ)}, form={"assetId": asset} if asset else None)
def listing(jar, **qs):
    from urllib.parse import urlencode
    return curl(jar, "GET", "/api/assets" + ("?" + urlencode(qs) if qs else ""))
def names(res): return [i["name"] for i in res["items"]]
