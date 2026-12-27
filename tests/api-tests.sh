#!/usr/bin/env bash
# Start a fresh server first (npm start), then in another terminal: npm test
BASE="${BASE:-http://127.0.0.1:3000}"
PASS=0; FAIL=0
TMP="$(mktemp)"; trap 'rm -f "$TMP"' EXIT
JSON='Content-Type: application/json'

# check "name" expected_status "body substring ('' = empty body)" curl-args...
check() {
  local name="$1" want="$2" text="$3"; shift 3
  : > "$TMP"
  local got body ok=1
  got=$(curl -sS -o "$TMP" -w '%{http_code}' "$@")
  body="$(cat "$TMP")"
  [[ "$got" == "$want" ]] || ok=0
  if [[ -z "$text" ]]; then [[ -z "$body" ]] || ok=0; else [[ "$body" == *"$text"* ]] || ok=0; fi
  if (( ok )); then PASS=$((PASS+1)); echo "PASS  $name"; else FAIL=$((FAIL+1)); echo "FAIL  $name"; fi
  echo "      expected $want, got $got"
  echo "      body: ${body:0:300}"
}

R="$BASE/registrations"

check "valid create" 201 '"attendeeName":"Asha Rao"' -X POST "$R" -H "$JSON" \
  -d '{"attendeeName":"Asha Rao","eventCode":"TECH-2026","attended":false}'
ID=$(sed -n 's/.*"id":"\([^"]*\)".*/\1/p' "$TMP")
[[ -n "$ID" ]] || { echo "No ID returned; is the server running?"; exit 1; }

check "get collection" 200 '"total":1' "$R"
check "get detail" 200 "\"id\":\"$ID\"" "$R/$ID"
check "patch attendance" 200 '"attended":true' -X PATCH "$R/$ID" -H "$JSON" -d '{"attended":true}'
check "filter attended=true" 200 '"total":1' "$R?attended=true"
check "filter attended=false" 200 '"total":0' "$R?attended=false"

check "invalid JSON" 400 '"code":"INVALID_JSON"' -X POST "$R" -H "$JSON" -d '{"attendeeName":'
check "wrong field type" 400 'must be a boolean' -X POST "$R" -H "$JSON" \
  -d '{"attendeeName":"A","eventCode":"TECH-2026","attended":"yes"}'
check "unknown field" 400 'unknown field' -X POST "$R" -H "$JSON" \
  -d '{"attendeeName":"A","eventCode":"TECH-2026","attended":true,"admin":true}'
check "client-supplied id" 400 'unknown field' -X PATCH "$R/$ID" -H "$JSON" -d '{"id":"x"}'
check "bad event code" 400 '"field":"eventCode"' -X PATCH "$R/$ID" -H "$JSON" -d '{"eventCode":"tech26"}'
check "name too long" 400 '1-80 characters' -X PATCH "$R/$ID" -H "$JSON" \
  -d "{\"attendeeName\":\"$(printf 'a%.0s' {1..81})\"}"
check "empty patch" 400 'at least one field' -X PATCH "$R/$ID" -H "$JSON" -d '{}'
check "wrong content type" 415 'UNSUPPORTED_MEDIA_TYPE' -X POST "$R" -H 'Content-Type: text/plain' -d 'hi'
check "body too large" 413 'PAYLOAD_TOO_LARGE' -X POST "$R" -H "$JSON" \
  -d "{\"attendeeName\":\"$(head -c 11000 /dev/zero | tr '\0' a)\"}"
check "limit out of range" 400 'from 1 to 50' "$R?limit=1000"
check "missing ID (unknown record)" 404 '"code":"NOT_FOUND"' "$R/does-not-exist"
check "missing ID (PATCH without ID)" 405 'METHOD_NOT_ALLOWED' -X PATCH "$R" -H "$JSON" -d '{}'
check "failed requests changed nothing" 200 '"attendeeName":"Asha Rao","eventCode":"TECH-2026","attended":true' "$R/$ID"
check "delete (first)" 204 '' -X DELETE "$R/$ID"
check "delete (second)" 404 '"code":"NOT_FOUND"' -X DELETE "$R/$ID"
check "get after delete" 404 '"code":"NOT_FOUND"' "$R/$ID"

echo; echo "Passed: $PASS  Failed: $FAIL"
(( FAIL == 0 ))
