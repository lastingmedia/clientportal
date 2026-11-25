import sys, os; sys.path.insert(0, sys.argv[2]); os.environ["S"] = sys.argv[1]
from h import *
import h, json as J, re, subprocess as sp, time, base64, hmac, hashlib, struct
S_ = sys.argv[1]
def code(jar, method, path, body=None): return curl(jar, method, path, body)[0]
def totp(secret, offset=0):
    key = base64.b32decode(secret.replace(" ", "") + "=" * (-len(secret.replace(" ", "")) % 8))
    step = int(time.time() // 30) + offset
    hm = hmac.new(key, struct.pack(">Q", step), hashlib.sha1).digest(); o = hm[-1] & 15
    return str((struct.unpack(">I", hm[o:o + 4])[0] & 0x7fffffff) % 1000000).zfill(6)
def accept(link, jar):
    sp.run(["curl", "-s", "-o", "/dev/null", "-c", f"{S_}/{jar}.jar", "-X", "POST", h.B + "/api/auth/verify", "-H", f"Origin: {h.B}", "-H", "Content-Type: application/json", "--data-binary", J.dumps({"token": re.search(r"token=([^&\s]+)", link).group(1), "password": PW})])
def login(email, password=PW):  # returns (status, body, got_cookie)
    r = sp.run(["curl", "-s", "-i", "-X", "POST", h.B + "/api/auth/login", "-H", f"Origin: {h.B}", "-H", "Content-Type: application/json", "--data-binary", J.dumps({"email": email, "password": password})], capture_output=True).stdout.decode()
    head, _, body = r.partition("\r\n\r\n"); st = int(head.split(" ", 2)[1])
    return st, J.loads(body), "rt_session" in head
def mfa(challenge, c, jar=None):
    cmd = ["curl", "-s", "-i", "-X", "POST", h.B + "/api/auth/login/mfa", "-H", f"Origin: {h.B}", "-H", "Content-Type: application/json", "--data-binary", J.dumps({"challenge": challenge, "code": c})]
    if jar: cmd += ["-c", f"{S_}/{jar}.jar"]
    r = sp.run(cmd, capture_output=True).stdout.decode(); head, _, body = r.partition("\r\n\r\n")
    return int(head.split(" ", 2)[1]), (J.loads(body) if body.strip().startswith("{") else {}), "rt_session" in head

sign_in("owner@example.test", "owner")
accept(curl("owner", "POST", "/api/people", {"email": "team@example.test", "name": "Tess Team", "role": "team"})[1]["link"], "team")
accept(curl("owner", "POST", "/api/people", {"email": "cli@example.test", "name": "Cleo", "role": "client"})[1]["link"], "cli")

print("== turning two-factor on")
chk("anonymous cannot start setup", code(None, "POST", "/api/auth/2fa/setup"), 401)
st, d = curl("cli", "POST", "/api/auth/2fa/setup"); chk("setup gives a secret, a link and a QR code", (st, bool(d["secret"]), d["uri"].startswith("otpauth://totp/"), d["qr"].startswith("data:image/png;base64,")), (200, True, True, True))
SECRET = d["secret"]
chk("not active before a code is confirmed", login("cli@example.test")[1].get("mfa"), None)
chk("a wrong code doesn't turn it on", code("cli", "POST", "/api/auth/2fa/enable", {"code": "000000"}), 400)
chk("a malformed code doesn't either", code("cli", "POST", "/api/auth/2fa/enable", {"code": "abc"}), 400)
st, d = curl("cli", "POST", "/api/auth/2fa/enable", {"code": totp(SECRET)}); chk("the right code turns it on", (st, len(d["backupCodes"])), (200, 8))
BACKUP = d["backupCodes"]
chk("backup codes look right and aren't stored in the clear", (bool(re.match(r"^[0-9a-f]{5}-[0-9a-f]{5}$", BACKUP[0])), BACKUP[0] in db("select backup_codes from users where email='cli@example.test'")[0]["backup_codes"]), (True, False))
chk("the secret is encrypted at rest", SECRET.replace(" ", "") in db("select totp_secret from users where email='cli@example.test'")[0]["totp_secret"], False)
chk("turning it on twice is refused", code("cli", "POST", "/api/auth/2fa/setup"), 409)

print("== signing in with it")
st, body, cookie = login("cli@example.test"); chk("right password now only starts a challenge (no session yet)", (st, body.get("mfa"), cookie), (200, True, False))
CH = body["challenge"]
chk("a wrong code is refused and gives no session", mfa(CH, "123456")[0::2], (401, False))
time.sleep(0.1)
c = totp(SECRET, 1)  # the enable step is spent; the next one is the first usable code
st, b, cookie = mfa(CH, c, "cli"); chk("the right code signs in", (st, cookie), (200, True))
chk("and the session works", code("cli", "GET", "/api/projects"), 200)
chk("the challenge works only once", mfa(CH, totp(SECRET))[0], 400)
st, body, _ = login("cli@example.test"); CH2 = body["challenge"]
chk("a code can't be replayed", mfa(CH2, c)[0], 401)
chk("a wrong password never reaches the second step", login("cli@example.test", "wrong-password-1")[0:2], (401, {"error": "Incorrect email or password"}))
chk("an unknown challenge is refused", mfa("nope", "123456")[0], 400)
st, b, cookie = mfa(CH2, BACKUP[0]); chk("a backup code signs in", (st, cookie), (200, True))
st, body, _ = login("cli@example.test"); CH3 = body["challenge"]
chk("...but only once", mfa(CH3, BACKUP[0])[0], 401)
chk("backup codes are case/space tolerant", mfa(CH3, "  " + BACKUP[1].upper() + " ")[0], 200)
chk("seven left", len(J.loads(db("select backup_codes from users where email='cli@example.test'")[0]["backup_codes"])), 6)
st, body, _ = login("cli@example.test"); CH4 = body["challenge"]
for i in range(8): last = mfa(CH4, "00000%d" % i)[0]
chk("guessing codes is rate limited", last, 429)
db("delete from rate_limits where key like 'mfa:%'")  # the lockout is the point of that check; start the next ones clean

print("== reset links can't bypass it")
sp.run(["curl", "-s", "-X", "POST", h.B + "/api/auth/request", "-H", f"Origin: {h.B}", "-H", "Content-Type: application/json", "--data-binary", J.dumps({"email": "cli@example.test"})]); time.sleep(1.5)
tok = re.findall(r"auth/verify\?token=([^&\s]+)", open(f"{S_}/srv-reg.log").read())[-1]
v = lambda extra: curl(None, "POST", "/api/auth/verify", {"token": tok, "password": "A-brand-new-pass-1", **extra})
st, d = v({}); chk("link + new password without a code is refused", (st, d.get("needs2fa")), (401, True))
chk("a wrong code is refused", v({"code": "111111"})[0], 401)
chk("the link wasn't used up by the failures", db("select used_at from login_tokens where email='cli@example.test'")[0]["used_at"], None)
chk("link + password + code works (a backup code here)", v({"code": BACKUP[2]})[0], 200)

print("== turning it off, and admin reset")
sign_in("cli@example.test", "cli") if False else None
st, body, _ = login("cli@example.test", "A-brand-new-pass-1")
chk("the new password now needs a code too", body.get("mfa"), True)
mfa(body["challenge"], BACKUP[4], "cli")
chk("turning off needs the password", code("cli", "POST", "/api/auth/2fa/disable", {"password": "nope", "code": BACKUP[3]}), 400)
chk("...and a code", code("cli", "POST", "/api/auth/2fa/disable", {"password": "A-brand-new-pass-1", "code": "000000"}), 400)
chk("with both it turns off", code("cli", "POST", "/api/auth/2fa/disable", {"password": "A-brand-new-pass-1", "code": BACKUP[3]}), 200)
chk("sign-in is back to just a password", login("cli@example.test", "A-brand-new-pass-1")[1].get("mfa"), None)
curl("cli", "POST", "/api/auth/2fa/setup"); st, d = curl("cli", "POST", "/api/auth/2fa/setup")
cid = db("select id from users where email='cli@example.test'")[0]["id"]
S2 = d["secret"]; curl("cli", "POST", "/api/auth/2fa/enable", {"code": totp(S2)})
chk("People list shows who has it on", [p["twoFactor"] for p in curl("owner", "GET", "/api/people")[1] if p["email"] == "cli@example.test"], [True])
chk("a team member can reset a client", code("team", "DELETE", f"/api/people/{cid}/2fa"), 200)
chk("...which turns it off and signs them out", (login("cli@example.test", "A-brand-new-pass-1")[1].get("mfa"), code("cli", "GET", "/api/projects")), (None, 401))
tid = db("select id from users where email='team@example.test'")[0]["id"]
sp.run(["curl", "-s", "-o", "/dev/null", "-c", f"{S_}/cli.jar", "-X", "POST", h.B + "/api/auth/login", "-H", f"Origin: {h.B}", "-H", "Content-Type: application/json", "--data-binary", J.dumps({"email": "cli@example.test", "password": "A-brand-new-pass-1"})])
chk("a client can't reset anyone", code("cli", "DELETE", f"/api/people/{tid}/2fa"), 403)
sign_in("cli@example.test", "cli") if False else None

print("== team policy")
chk("off by default", curl("owner", "GET", "/api/settings")[1]["require2fa"], False)
chk("no reminder when the policy is off", "asks everyone to use two-factor" in curl("team", "GET", "/", raw=True)[2].decode(errors="replace"), False)
chk("admin switches it on", curl("owner", "PATCH", "/api/settings", {"require2fa": True})[1]["require2fa"], True)
chk("team members without it see a reminder", "asks everyone to use two-factor" in curl("team", "GET", "/", raw=True)[2].decode(errors="replace"), True)
chk("only admins can change the policy", code("team", "PATCH", "/api/settings", {"require2fa": False}), 403)
print(f"passed={h.passed} failed={h.failed}")
