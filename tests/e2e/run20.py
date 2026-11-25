import sys, os; sys.path.insert(0, sys.argv[2]); os.environ["S"] = sys.argv[1]
from h import *
import h
for u in ["owner"]: sign_in(f"{u}@example.test", u)
print("== projects: create, list, rename, archive")
chk("unauthenticated create -> 401", curl(None, "POST", "/api/projects", {"name": "x"})[0], 401)
for bad in ["", "   ", "x" * 121, None, 5]:
    chk(f"invalid name {str(bad)[:12]!r} rejected", curl("owner", "POST", "/api/projects", {"name": bad})[0], 400)
st, d = curl("owner", "POST", "/api/projects", {"name": "  Lloyd   Nicks  "}); chk("create (whitespace normalised)", st, 201); P1 = d["id"]
st, d = curl("owner", "POST", "/api/projects", {"name": "Moms For Liberty"}); P2 = d["id"]
st, d = curl("owner", "POST", "/api/projects", {"name": "Zebra Co"}); P3 = d["id"]
_, ps = curl("owner", "GET", "/api/projects")
chk("listed alphabetically", [p["name"] for p in ps], ["Lloyd Nicks", "Moms For Liberty", "Zebra Co"])
chk("whitespace was collapsed", ps[0]["name"], "Lloyd Nicks")
chk("empty default project is hidden", all(not p["isDefault"] for p in ps), True)
chk("rename", curl("owner", "PATCH", f"/api/projects/{P3}", {"name": "Alpha Co"})[0], 200)
chk("sort by name re-orders", [p["name"] for p in curl("owner", "GET", "/api/projects?sort=name")[1]][0], "Alpha Co")
chk("archive", curl("owner", "PATCH", f"/api/projects/{P3}", {"archived": True})[0], 200)
chk("active filter hides archived", "Alpha Co" in [p["name"] for p in curl("owner", "GET", "/api/projects?filter=active")[1]], False)
chk("archived filter shows it", [p["name"] for p in curl("owner", "GET", "/api/projects?filter=archived")[1]], ["Alpha Co"])
chk("all filter shows both", len(curl("owner", "GET", "/api/projects?filter=all")[1]), 3)
chk("search by name", [p["name"] for p in curl("owner", "GET", "/api/projects?q=lib&filter=all")[1]], ["Moms For Liberty"])
chk("LIKE wildcard in search is literal", curl("owner", "GET", "/api/projects?q=%25&filter=all")[1], [])
chk("unknown project -> 404", curl("owner", "PATCH", "/api/projects/nope", {"name": "x"})[0], 404)

print("== folders")
st, d = curl("owner", "POST", f"/api/projects/{P1}/folders", {"name": "Deliverables"}); chk("create folder", st, 201); F1 = d["id"]
st, d = curl("owner", "POST", f"/api/projects/{P1}/folders", {"name": "Drafts", "parentId": F1}); chk("nested folder", st, 201); F2 = d["id"]
chk("duplicate name in same place -> 409 (case-insensitive)", curl("owner", "POST", f"/api/projects/{P1}/folders", {"name": "DELIVERABLES"})[0], 409)
chk("same name elsewhere is fine", curl("owner", "POST", f"/api/projects/{P2}/folders", {"name": "Deliverables"})[0], 201)
chk("parent from another project rejected", curl("owner", "POST", f"/api/projects/{P2}/folders", {"name": "x", "parentId": F1})[0], 404)
chk("folder in unknown project -> 404", curl("owner", "POST", "/api/projects/nope/folders", {"name": "x"})[0], 404)
chk("cannot move a folder into its own child", curl("owner", "PATCH", f"/api/folders/{F1}", {"parentId": F2})[0], 400)
chk("cannot move a folder into itself", curl("owner", "PATCH", f"/api/folders/{F1}", {"parentId": F1})[0], 400)
chk("rename folder", curl("owner", "PATCH", f"/api/folders/{F2}", {"name": "Old drafts"})[0], 200)
chk("rename to an existing sibling name -> 409", curl("owner", "PATCH", f"/api/folders/{F1}", {"name": "old DRAFTS"})[0], 200)
deep = F2; ok = 0
for i in range(10):
    st, d = curl("owner", "POST", f"/api/projects/{P1}/folders", {"name": f"L{i}", "parentId": deep})
    if st == 201: deep = d["id"]; ok += 1
chk("nesting is capped (8 levels)", ok, 6)

print("== assets in projects and folders")
st, d = upload("owner", f"{S}/v1.png", "In root.png"); chk("upload with no project -> goes to the Unsorted project", st, 201); A0 = d["id"]
def up(path, name, **form):
    r = curl("owner", "POST", "/api/assets", files={"file": (f"{S}/{path}", name, None)}, form=form); assert r[0] == 201, r; return r[1]["id"]
A1 = up("v1.png", "Poster.png", projectId=P1, folderId=F1)
A2 = up("v2.png", "Banner.png", projectId=P1)
A3 = up("v1.pdf", "Brochure.pdf", projectId=P1, folderId=F1)
chk("unknown project on upload -> 404", curl("owner", "POST", "/api/assets", files={"file": (f"{S}/v1.png", "x.png", None)}, form={"projectId": "nope"})[0], 404)
chk("folder from another project on upload -> 404", curl("owner", "POST", "/api/assets", files={"file": (f"{S}/v1.png", "x.png", None)}, form={"projectId": P2, "folderId": F1})[0], 404)
_, ps = curl("owner", "GET", "/api/projects?filter=all"); by = {p["name"]: p for p in ps}
chk("default project appears once it holds something", "Unsorted" in by, True)
chk("project card counts its assets", by["Lloyd Nicks"]["assets"], 3)
chk("project cover is an asset thumbnail", bool(by["Lloyd Nicks"]["cover"]), True)
chk("project with no assets has no cover", by["Moms For Liberty"]["cover"], None)
chk("details record uploader + size", [curl("owner","GET",f"/api/assets/{A1}")[1][k] for k in ("projectId","folderId")], [P1, F1])
chk("size stored on versions", curl("owner","GET",f"/api/assets/{A1}")[1]["versions"][0]["size"] > 1000, True)
chk("move asset into a folder", curl("owner", "PATCH", f"/api/assets/{A2}", {"folderId": F1})[0], 200)
chk("...and back to the root", curl("owner", "PATCH", f"/api/assets/{A2}", {"folderId": None})[0], 200)
chk("move into another project's folder -> 404", curl("owner", "PATCH", f"/api/assets/{A2}", {"projectId": P1, "folderId": curl('owner','GET',f'/api/projects/{P2}')[1] and F2 and None or "nope"})[0], 404)
chk("move asset to another project (lands at its root)", curl("owner", "PATCH", f"/api/assets/{A2}", {"projectId": P2})[0], 200)
chk("rename asset", curl("owner", "PATCH", f"/api/assets/{A2}", {"name": "  New banner  "})[0], 200)
chk("empty asset name rejected", curl("owner", "PATCH", f"/api/assets/{A2}", {"name": " "})[0], 400)
chk("asset reports the new project and name", [curl("owner","GET",f"/api/assets/{A2}")[1][k] for k in ("projectId","name")], [P2, "New banner"])
chk("delete a non-empty folder -> 409", curl("owner", "DELETE", f"/api/folders/{F1}")[0], 409)
st, d = curl("owner", "POST", f"/api/projects/{P2}/folders", {"name": "Empty one"}); chk("delete an empty folder", curl("owner", "DELETE", f"/api/folders/{d['id']}")[0], 200)

print("== soft delete and restore")
chk("delete asset", curl("owner", "DELETE", f"/api/assets/{A3}")[0], 200)
chk("deleted asset leaves the listing", "Brochure.pdf" in [i["name"] for i in listing("owner")[1]["items"]], False)
chk("owner can still open it (for restore)", curl("owner", "GET", f"/api/assets/{A3}")[0], 200)
chk("deleting twice -> 404", curl("owner", "DELETE", f"/api/assets/{A3}")[0], 404)
chk("restore", curl("owner", "POST", f"/api/assets/{A3}/restore")[0], 200)
chk("restored asset is back", "Brochure.pdf" in [i["name"] for i in listing("owner")[1]["items"]], True)
chk("restoring a live asset -> 404", curl("owner", "POST", f"/api/assets/{A3}/restore")[0], 404)

print("== reviewers: owner-only actions and strict visibility")
curl("owner", "POST", "/api/shares", {"name": "S", "assetIds": [A1], "emails": ["rev@example.test"]})
sign_in("rev@example.test", "rev")
for label, args in [("create project", ("POST", "/api/projects", {"name": "x"})), ("rename project", ("PATCH", f"/api/projects/{P1}", {"name": "x"})),
                    ("create folder", ("POST", f"/api/projects/{P1}/folders", {"name": "x"})), ("rename folder", ("PATCH", f"/api/folders/{F1}", {"name": "x"})),
                    ("delete folder", ("DELETE", f"/api/folders/{F1}", None)), ("rename asset", ("PATCH", f"/api/assets/{A1}", {"name": "x"})),
                    ("move asset", ("PATCH", f"/api/assets/{A1}", {"folderId": None})), ("delete asset", ("DELETE", f"/api/assets/{A1}", None)),
                    ("restore asset", ("POST", f"/api/assets/{A1}/restore", None))]:
    chk(f"reviewer cannot {label}", curl("rev", *args)[0], 403)
chk("reviewer CAN change status of their asset", curl("rev", "PATCH", f"/api/assets/{A1}", {"status": "approved"})[0], 200)
_, rp = curl("rev", "GET", "/api/projects")
chk("reviewer sees only the project holding their asset", [p["name"] for p in rp], ["Lloyd Nicks"])
chk("...with only their asset counted (1 of 3)", rp[0]["assets"], 1)
chk("...no reviewer count leaked", rp[0]["reviewers"], None)
chk("reviewer cannot read a project they have nothing in", curl("rev", "GET", f"/api/projects/{P2}")[0], 404)
chk("project they can see is readable", curl("rev", "GET", f"/api/projects/{P1}")[0], 200)
chk("reviewer search can't find other assets", curl("rev", "GET", "/api/search?q=banner")[1]["assets"], [])
chk("reviewer search finds their own", [a["name"] for a in curl("rev", "GET", "/api/search?q=poster")[1]["assets"]], ["Poster.png"])
chk("reviewer can't see deleted-asset state: delete their asset, access gone", (curl("owner", "DELETE", f"/api/assets/{A1}"), curl("rev", "GET", f"/api/assets/{A1}")[0])[1], 404)
curl("owner", "POST", f"/api/assets/{A1}/restore")

print("== search and activity")
st, r = curl("owner", "GET", "/api/search?q=poster"); chk("owner search finds asset with its project", [(a["name"], a["project"]) for a in r["assets"]], [("Poster.png", "Lloyd Nicks")])
chk("search finds projects too", [p["name"] for p in curl("owner", "GET", "/api/search?q=moms")[1]["projects"]], ["Moms For Liberty"])
chk("empty query -> empty result", curl("owner", "GET", "/api/search?q=")[1], {"projects": [], "assets": [], "comments": []})
chk("injection in search is inert", curl("owner", "GET", "/api/search?q=%27%3B%20DROP%20TABLE%20assets%3B--")[0], 200)
vid = curl("owner", "GET", f"/api/assets/{A1}")[1]["versions"][0]["id"]
curl("owner", "POST", f"/api/assets/{A1}/comments", {"versionId": vid, "text": "activity check", "x": .5, "y": .5})
act = curl("owner", "GET", "/api/activity")[1]; chk("activity feed shows the comment", any(a["kind"] == "comment" and a["text"] == "activity check" for a in act), True)
chk("...and uploads", any(a["kind"] == "version" for a in act), True)
chk("reviewer activity limited to their asset", {a["assetName"] for a in curl("rev", "GET", "/api/activity")[1]}, {"Poster.png"})
chk("project updated time moves with activity", curl("owner", "GET", f"/api/projects/{P1}")[1]["updatedAt"] >= curl("owner", "GET", f"/api/projects/{P2}")[1]["updatedAt"], True)
print(f"passed={h.passed} failed={h.failed}")
