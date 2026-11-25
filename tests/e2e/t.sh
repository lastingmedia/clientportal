B=http://localhost:3457; S=$1; O="Origin: $B"; J="Content-Type: application/json"
pass=0; fail=0
chk(){ if [ "$2" = "$3" ]; then pass=$((pass+1)); echo "PASS  $1 ($2)"; else fail=$((fail+1)); echo "FAIL  $1 (got $2, want $3)"; fi; }
code(){ curl -s -o /dev/null -w '%{http_code}' "$@"; }
jv(){ python3 -c "import sys,json;print(json.load(sys.stdin)$1)"; }

# sign_in EMAIL JAR -> performs the magic-link flow, reading the link from the server log
sign_in(){
  : > /dev/null
  n0=$(grep -c 'auth/verify?token' $S/srv.log)
  curl -s -XPOST $B/api/auth/request -H "$O" -H "$J" -d "{\"email\":\"$1\"}" >/dev/null
  sleep 1
  link=$(grep -o 'http[^ ]*auth/verify?token=[^& ]*' $S/srv.log | tail -1)
  n1=$(grep -c 'auth/verify?token' $S/srv.log)
  [ "$n1" -gt "$n0" ] || { echo "(no link issued for $1)"; return 1; }
  tok=${link##*token=}
  curl -s -c $2 -o /dev/null -XPOST $B/api/auth/verify -H "$O" -H "$J" -d "{\"token\":\"$tok\"}"
  echo $tok > $2.tok
}
