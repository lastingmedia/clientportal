import sys, os; sys.path.insert(0, sys.argv[2]); os.environ["S"] = sys.argv[1]
from h import *
import h, json as J, re, subprocess as sp
S_ = sys.argv[1]
def code(jar, method, path, body=None): return curl(jar, method, path, body)[0]
def accept(link, jar):
    sp.run(["curl", "-s", "-o", "/dev/null", "-c", f"{S_}/{jar}.jar", "-X", "POST", h.B + "/api/auth/verify", "-H", f"Origin: {h.B}", "-H", "Content-Type: application/json", "--data-binary", J.dumps({"token": re.search(r"token=([^&\s]+)", link).group(1), "password": PW})])
sign_in("owner@example.test", "owner")
accept(curl("owner", "POST", "/api/people", {"email": "cli@example.test", "role": "client"})[1]["link"], "cli")
up = lambda jar, path, name: curl(jar, "POST", "/api/me/avatar", files={"file": (path, name, None)})
print("== profile picture")
chk("anonymous upload -> 401", curl(None, "POST", "/api/me/avatar", files={"file": (f"{S_}/v1.png", "a.png", None)})[0], 401)
st, d = up("owner", f"{S_}/v1.png", "me.png"); chk("admin (environment) can upload", st, 200)
chk("url is versioned", bool(re.match(r"/api/avatar/[0-9a-f-]{36}\?v=[0-9a-f]{8}$", d["url"])), True)
path = d["url"].split("?")[0]
st, hdr, data = curl("owner", "GET", d["url"], raw=True)
chk("served as webp", (st, hdr["content-type"]), (200, "image/webp"))
open(f"{S_}/av.webp", "wb").write(data); m = meta(f"{S_}/av.webp")
chk("cropped to a 256px square webp", (m["w"], m["h"], m["f"]), (256, 256, "webp"))
chk("another signed-in user can see it", curl("cli", "GET", d["url"], raw=True)[0], 200)
chk("signed-out cannot", curl(None, "GET", d["url"], raw=True)[0], 401)
chk("unknown id -> 404", curl("owner", "GET", "/api/avatar/00000000-0000-0000-0000-000000000000", raw=True)[0], 404)
old = db("select avatar from users where email='owner@example.test'")[0]["avatar"]
chk("stored under a server-made name", bool(re.match(r"[0-9a-f-]{36}\.webp$", old)), True)
st, d2 = up("owner", f"{S_}/v2.pdf", "fake.png"); chk("a PDF named .png is refused", st, 415 if st == 415 else 400)
open(f"{S_}/notimg.png", "w").write("hello this is not an image"); chk("text renamed .png refused", up("owner", f"{S_}/notimg.png", "x.png")[0] in (400, 415), True)
chk("a bad upload leaves the old picture", db("select avatar from users where email='owner@example.test'")[0]["avatar"], old)
big = f"{S_}/big5.bin"; open(big, "wb").write(b"\x89PNG\r\n\x1a\n" + b"0" * (5 * 1024 * 1024 + 10))
chk("over 5 MB refused", up("owner", big, "big.png")[0], 413)
st, d3 = up("owner", f"{S_}/alpha.png", "second.png"); chk("replace with a new picture", st, 200)
new = db("select avatar from users where email='owner@example.test'")[0]["avatar"]
chk("new picture has a new name", new != old, True)
chk("old file is deleted from storage", os.path.exists(f"{S_}/data-reg/uploads/{old}"), False)
chk("new file exists", os.path.exists(f"{S_}/data-reg/uploads/{new}"), True)
st, d4 = up("cli", f"{S_}/v1.png", "c.png"); chk("a client can set theirs too", st, 200)

print("== name, comments, people list")
chk("set display name (strips @)", curl("owner", "PATCH", "/api/me/profile", {"name": "  @Olive   Owner "})[1]["name"], "Olive Owner")
P = curl("owner", "POST", "/api/projects", {"name": "Acme"})[1]["id"]
A = curl("owner", "POST", "/api/assets", files={"file": (f"{S_}/v1.png", "A.png", "image/png")}, form={"projectId": P})[1]["id"]
V = db("select id from versions where asset_id=?", A)[0]["id"]
curl("owner", "POST", f"/api/assets/{A}/comments", {"versionId": V, "text": "hello"})
_, cs = curl("owner", "GET", f"/api/assets/{A}/comments?version={V}")
chk("comment carries author name + avatar", (cs[0]["authorName"], cs[0]["authorAvatar"].startswith("/api/avatar/")), ("Olive Owner", True))
chk("people list has avatar urls", [p["avatarUrl"] is not None for p in curl("owner", "GET", "/api/people")[1] if p["email"] in ("owner@example.test", "cli@example.test")], [True, True])
chk("pages render with the picture", "/api/avatar/" in curl("owner", "GET", "/settings", raw=True)[2].decode(errors="replace"), True)
chk("remove picture", (code("owner", "DELETE", "/api/me/avatar"), db("select avatar from users where email='owner@example.test'")[0]["avatar"], os.path.exists(f"{S_}/data-reg/uploads/{new}")), (200, None, False))
chk("avatar 404 after removal", curl("cli", "GET", d["url"].split("?")[0], raw=True)[0], 404)
chk("csrf: no Origin -> 403", curl("owner", "DELETE", "/api/me/avatar", origin=False)[0], 403)
print(f"passed={h.passed} failed={h.failed}")
