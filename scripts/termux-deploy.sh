#!/usr/bin/env bash
# ──────────────────────────────────────────────────────────────────────────────
#  matjar1 — publish everything from Termux, in one command
#
#   1. installs what is missing (git, gh, node, rsync, openssl, firebase-tools)
#   2. signs in to GitHub and Firebase (all questions come first), creates the
#      Android signing key once and stores it as GitHub secrets
#   3. pushes this release to github.com/zayntahiri1-netizen/matjar2
#   4. waits for GitHub Actions to build the admin site, the public storefront,
#      the Android APK/AAB and the Windows program
#   5. publishes with the Firebase CLI: Firestore database (created on the first
#      run, in Madrid — see firebase.json) + security rules, e-mail sign-in,
#      the admin site with the store page, and the storefront; gives the payment
#      server (Supabase, free) its settings once it is set up
#   6. copies the APK, AAB and EXE to Download/matjar1
#
#  Run:   FIREBASE_ACCOUNT="owner@gmail.com" bash scripts/termux-deploy.sh
#  Optional environment:
#    FIREBASE_ACCOUNT="owner@gmail.com"  the Google account that owns the Firebase
#                                    project; added to the Firebase CLI if needed and
#                                    used for this project only (other projects keep
#                                    their account). Without it: the first signed-in
#                                    account that can open the project.
#    ADMIN_EMAILS="a@x.com,b@y.com"  accounts allowed into the shop's data
#                                    (default: FIREBASE_ACCOUNT; remembered for next time)
#    GH_TOKEN=...                    use this GitHub token instead of `gh auth login`
#    PAYPAL_SETUP=1                  asks for the payment server's Supabase project (ID + access
#                                    token) and the PayPal keys (client ID, secret, live/sandbox);
#                                    Enter skips. The PayPal secret is typed here and sent straight
#                                    to Supabase's secrets, never written to a file. No Blaze plan.
#                                    Run once; later runs keep the payment server up to date.
#  Safe to run again for every new version: finished set-up steps are skipped.
#  Messages are in English because Termux does not draw Arabic text correctly.
# ──────────────────────────────────────────────────────────────────────────────
set -euo pipefail
# Android stops Termux in the background during long runs (it ends with "signal 9"): hold a wake lock
if command -v termux-wake-lock >/dev/null 2>&1; then
  termux-wake-lock || true
  trap 'termux-wake-unlock >/dev/null 2>&1 || true' EXIT
fi

REPO="${GH_REPO:-zayntahiri1-netizen/matjar2}"
PROJECT="matjar1-a6721"
ADMIN_SITE="matjar1-a6721"
STORE_SITE="matjar1-a6721-store"
STORE_WEBAPP_ID="1:36320003091:web:91a4078a18c6083213ebe6"
WORK="${WORK_DIR:-$HOME/matjar2}"                        # git copy that is pushed to GitHub
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"   # the unzipped release
KEYS="$HOME/.matjar1-keys"                                # signing key + remembered owners (never pushed)
DOWNLOAD="/sdcard/Download"
OUT="$DOWNLOAD/matjar1"

step() { printf '\n\033[1;36m[%s] %s\033[0m\n' "$1" "$2"; }
ok()   { printf '\033[1;32m  ✓ %s\033[0m\n' "$*"; }
warn() { printf '\033[1;33m  ! %s\033[0m\n' "$*"; }
fail() { printf '\033[1;31m  ✗ %s\033[0m\n' "$*"; exit 1; }
# git talks to GitHub through gh's credentials: no token in URLs, files or the process list
gitgh() { git -C "$WORK" -c credential.helper= -c 'credential.helper=!gh auth git-credential' "$@"; }

# ── 1. tools ──────────────────────────────────────────────────────────────────
step 1/6 "Tools"
need=()
command -v git   >/dev/null 2>&1 || need+=(git)
command -v gh    >/dev/null 2>&1 || need+=(gh)
command -v node  >/dev/null 2>&1 || need+=(nodejs-lts)
command -v rsync >/dev/null 2>&1 || need+=(rsync)
command -v curl  >/dev/null 2>&1 || need+=(curl)
if [ ${#need[@]} -gt 0 ]; then pkg install -y "${need[@]}"; fi
if ! command -v openssl >/dev/null 2>&1; then pkg install -y openssl-tool 2>/dev/null || pkg install -y openssl; fi
if ! command -v firebase >/dev/null 2>&1; then npm install -g firebase-tools; fi
ok "git $(git --version | awk '{print $3}') · node $(node -v) · firebase $(firebase --version 2>/dev/null | tail -n1)"

# ── 2. sign-ins + Android signing key (every question is asked here) ─────────
step 2/6 "Sign-ins (GitHub, Firebase) and the Android signing key"
if [ -n "${GH_TOKEN:-}" ]; then
  export GH_TOKEN
elif ! gh auth status -h github.com >/dev/null 2>&1; then
  echo "  Sign in to GitHub: copy the 8-character code, press Enter, paste it in the browser page and authorise."
  BROWSER="${BROWSER:-termux-open-url}" gh auth login -h github.com -p https -s workflow -w
fi
if [ -z "${GH_TOKEN:-}" ] && ! grep -q "workflow" <<<"$(gh auth status -h github.com 2>&1 || true)"; then
  echo "  GitHub needs one more permission (workflow) to upload the build settings."
  BROWSER="${BROWSER:-termux-open-url}" gh auth refresh -h github.com -s workflow
fi
GH_LOGIN="$(gh api user -q .login 2>/dev/null)" || fail "GitHub refused the sign-in. Run the command again."
GH_ID="$(gh api user -q .id)"
GH_NAME="$(gh api user -q '.name // .login')"
gh repo view "$REPO" >/dev/null 2>&1 || fail "github.com/$REPO is not reachable with the account $GH_LOGIN."
ok "GitHub: $GH_LOGIN → $REPO"

# every Google account signed in to the Firebase CLI (lower case, one per line)
fb_accounts() {
  { firebase login:list 2>/dev/null || true; } \
    | sed -n 's/.*Logged in as \([^[:space:]]*@[^[:space:]]*\).*/\1/p; s/^[[:space:]]*- \([^[:space:]]*@[^[:space:]]*\).*/\1/p' \
    | tr '[:upper:]' '[:lower:]'
}
fb_opens() { grep -q "$PROJECT" <<<"$(firebase projects:list --account "$1" 2>/dev/null || true)"; }
fb_signin() {   # $1 = suggested account (optional)
  echo "  Sign in to Firebase with the Google account that owns $PROJECT${1:+ ($1)}:"
  echo "  answer n to any question, open the link, choose the account, allow,"
  echo "  check that the session ID matches, then copy the authorization code and paste it here."
  if [ -z "$(fb_accounts)" ]; then firebase login --no-localhost
  elif [ -n "${1:-}" ]; then firebase login:add "$1" --no-localhost
  else firebase login:add --no-localhost; fi
}
WANT="$(printf '%s' "${FIREBASE_ACCOUNT:-}" | tr '[:upper:]' '[:lower:]' | tr -d ' ')"
FB_EMAIL=""
if [ -n "$WANT" ]; then
  grep -qxF "$WANT" <<<"$(fb_accounts)" || fb_signin "$WANT"
  grep -qxF "$WANT" <<<"$(fb_accounts)" || fail "the Firebase CLI is not signed in as $WANT — run again and choose $WANT in the browser."
  fb_opens "$WANT" || fail "$WANT cannot open the Firebase project $PROJECT — check the account."
  FB_EMAIL="$WANT"
else
  while read -r a; do
    if [ -n "$a" ] && fb_opens "$a"; then FB_EMAIL="$a"; break; fi
  done <<<"$(fb_accounts)"
  if [ -z "$FB_EMAIL" ]; then
    fb_signin ""
    while read -r a; do
      if [ -n "$a" ] && fb_opens "$a"; then FB_EMAIL="$a"; break; fi
    done <<<"$(fb_accounts)"
  fi
  [ -n "$FB_EMAIL" ] || fail "none of the signed-in Google accounts can open $PROJECT — run again with FIREBASE_ACCOUNT=\"owner@gmail.com\"."
fi
ok "Firebase: $FB_EMAIL (can open $PROJECT)"

mkdir -p "$KEYS" && chmod 700 "$KEYS"
# accounts allowed into the shop's data (written into firestore.rules in step 5, never pushed)
if [ -n "${ADMIN_EMAILS:-}" ]; then owners="$ADMIN_EMAILS"; remember=1
elif [ -s "$KEYS/owners" ]; then owners="$(cat "$KEYS/owners")"; remember=0
else owners="$FB_EMAIL"; remember=0; fi
owners="$(printf '%s' "$owners" | tr '[:upper:]' '[:lower:]' | tr ';' ',' | tr -d ' \r\n' | sed 's/,,*/,/g; s/^,//; s/,$//')"
IFS=',' read -ra list <<<"$owners"
[ ${#list[@]} -gt 0 ] || fail "no owner e-mail — set ADMIN_EMAILS=\"you@gmail.com\" and run again."
for e in "${list[@]}"; do
  [[ "$e" =~ ^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$ ]] || fail "not an e-mail address: $e"
done
if [ "$remember" = 1 ]; then printf '%s\n' "$owners" > "$KEYS/owners" && chmod 600 "$KEYS/owners"; fi
ok "accounts allowed into the shop's data: ${owners//,/, }"
if [ "$remember" = 0 ] && ! grep -qxF "$FB_EMAIL" <<<"${owners//,/$'\n'}"; then
  warn "these were saved by an earlier run and do not include $FB_EMAIL — to change them: ADMIN_EMAILS=\"$FB_EMAIL\""
fi

SECRETS="$(gh secret list -R "$REPO" 2>/dev/null || true)"
if grep -q '^ANDROID_KEYSTORE_B64' <<<"$SECRETS"; then
  ok "Android signing key already stored in GitHub"
else
  if [ ! -f "$KEYS/upload.p12" ] && [ -f "$DOWNLOAD/matjar1-signing-key/upload.p12" ]; then
    cp "$DOWNLOAD/matjar1-signing-key/upload.p12" "$DOWNLOAD/matjar1-signing-key/password.txt" "$KEYS/"
    ok "signing key restored from Download/matjar1-signing-key"
  fi
  if [ ! -f "$KEYS/upload.p12" ]; then
    PW="$(openssl rand -hex 16)"
    openssl req -x509 -newkey rsa:2048 -sha256 -days 10000 -nodes \
      -subj "/CN=Ahmed Bakkali Tahiri/O=Tahiro/C=MA" \
      -keyout "$KEYS/upload.key" -out "$KEYS/upload.crt" >/dev/null 2>&1
    openssl pkcs12 -export -inkey "$KEYS/upload.key" -in "$KEYS/upload.crt" -name upload \
      -out "$KEYS/upload.p12" -passout "pass:$PW"
    printf '%s\n' "$PW" > "$KEYS/password.txt"
    rm -f "$KEYS/upload.key"
    ok "new Android signing key created"
  fi
  chmod 600 "$KEYS"/*
  if [ -d "$DOWNLOAD" ]; then
    mkdir -p "$DOWNLOAD/matjar1-signing-key"
    cp "$KEYS/upload.p12" "$KEYS/password.txt" "$DOWNLOAD/matjar1-signing-key/"
    ok "backup copy in Download/matjar1-signing-key — keep it private; every Google Play update needs this key"
  fi
  PW="$(head -n1 "$KEYS/password.txt")"
  base64 -w0 "$KEYS/upload.p12" | gh secret set ANDROID_KEYSTORE_B64 -R "$REPO"
  printf '%s' "$PW" | gh secret set ANDROID_KEYSTORE_PASSWORD -R "$REPO"
  printf '%s' "$PW" | gh secret set ANDROID_KEY_PASSWORD -R "$REPO"
  printf 'upload'   | gh secret set ANDROID_KEY_ALIAS -R "$REPO"
  ok "signing key saved as GitHub secrets (encrypted, never shown in the repository)"
fi

# ── payments: the payment server on Supabase (free) and the PayPal keys — asked only with PAYPAL_SETUP=1 ──
# Kept on this phone for later runs (never pushed): the Supabase project and token, the PayPal client
# ID, live/sandbox and webhook ID, and the billing robot (the Firebase account the payment server
# writes the paid months with). The PayPal secret stays in memory and goes to Supabase's secrets.
PAYPAL_FILE="$KEYS/paypal.env"
SB_FILE="$KEYS/supabase.env"
ROBOT_FILE="$KEYS/robot.env"
kv() { [ -f "$1" ] && sed -n "s/^$2=//p" "$1" | head -n1 || true; }
PP_ID="$(kv "$PAYPAL_FILE" PP_ID)"; PP_ENV="$(kv "$PAYPAL_FILE" PP_ENV)"; PP_WEBHOOK="$(kv "$PAYPAL_FILE" PP_WEBHOOK)"; PP_SECRET=""
SB_REF="$(kv "$SB_FILE" SB_REF)"; SB_TOKEN="$(kv "$SB_FILE" SB_TOKEN)"
RB_EMAIL="$(kv "$ROBOT_FILE" RB_EMAIL)"; RB_PASSWORD="$(kv "$ROBOT_FILE" RB_PASSWORD)"; RB_UID="$(kv "$ROBOT_FILE" RB_UID)"
[ "$PP_ENV" = sandbox ] || PP_ENV=live
PAYMENTS_CHANGED=0
# curl with an Authorization header kept off the command line (a file only this account can read, removed at once)
CURL_CFG="$KEYS/.curl-header"
hdr_curl() {
  local h="$1" rc=0
  shift
  ( umask 077; printf 'header = "%s"\n' "$h" > "$CURL_CFG" )
  curl -sS -m 30 -K "$CURL_CFG" "$@" || rc=$?
  rm -f "$CURL_CFG"
  return $rc
}
sb_api() { hdr_curl "Authorization: Bearer $SB_TOKEN" "$@"; }
pp_api() { if [ "$PP_ENV" = sandbox ]; then echo "https://api-m.sandbox.paypal.com"; else echo "https://api-m.paypal.com"; fi; }
# a PayPal access token; the keys go to curl on its standard input, not on the command line
pp_token() {
  printf 'user = "%s:%s"\n' "$PP_ID" "$PP_SECRET" \
    | curl -sS -m 30 -K - -d grant_type=client_credentials "$(pp_api)/v1/oauth2/token" 2>/dev/null \
    | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{process.stdout.write(JSON.parse(s).access_token||"")}catch{}})'
}
if [ "${PAYPAL_SETUP:-0}" = 1 ]; then
  # a token works for the project: it can read it (and later deploy the server and save its settings)
  sb_ok() { [[ "$(sb_api -o /dev/null -w '%{http_code}' "$@" 2>/dev/null || true)" =~ ^20[0-9]$ ]]; }
  echo "  Payment server (Supabase, free): supabase.com → your project → Project Settings → General → Project ID"
  if [ -n "$SB_REF" ]; then
    echo "  (or paste the project's address, https://….supabase.co). Press Enter without typing to keep the project $SB_REF."
  else
    echo "  (or paste the project's address, https://….supabase.co). Press Enter without typing to keep payments by hand for now."
  fi
  read -r -p "  Supabase Project ID: " in_ref || in_ref=""
  # the ID alone, or taken out of https://<id>.supabase.co or supabase.com/dashboard/project/<id>
  in_ref="$(printf '%s' "$in_ref" | tr -d ' \r\n' | tr '[:upper:]' '[:lower:]' \
    | sed -E 's|^https?://||; s|^([a-z]{20})\.supabase\.co([/?].*)?$|\1|; s|^(www\.)?supabase\.com/dashboard/project/([a-z]{20})([/?].*)?$|\2|')"
  if [ -n "$in_ref" ]; then
    # Termux's regular expressions (Android's) refuse repeat counts above 255: keep every {m,n} at 255 or less
    [[ "$in_ref" =~ ^[a-z]{20}$ ]] || fail "that is not a Supabase Project ID (20 small letters)."
    read -r -s -p "  Supabase access token, starts with sbp_ (hidden while you type): " in_tok || in_tok=""
    echo
    in_tok="$(printf '%s' "$in_tok" | tr -d ' \r\n')"
    [[ "$in_tok" =~ ^sbp_[A-Za-z0-9_.-]+$ ]] && [ "${#in_tok}" -ge 24 ] && [ "${#in_tok}" -le 400 ] \
      || fail "that is not a Supabase access token (it starts with sbp_)."
    SB_TOKEN="$in_tok"
    grep -q "\"$in_ref\"" <<<"$(sb_api "https://api.supabase.com/v1/projects/$in_ref" 2>/dev/null || true)" \
      || fail "Supabase refused this token for the project $in_ref — check both, then run again."
    # the token must also reach the project's functions and save its settings (this one is saved again later anyway)
    { sb_ok "https://api.supabase.com/v1/projects/$in_ref/functions" \
      && printf '[{"name":"FIREBASE_PROJECT_ID","value":"%s"}]' "$PROJECT" \
        | sb_ok -X POST -H 'Content-Type: application/json' --data-binary @- "https://api.supabase.com/v1/projects/$in_ref/secrets"; } \
      || fail "this token cannot deploy the payment server or save its settings — make a new one with Full access for this project (docs/DEPLOY.md, section 13), then run again."
    SB_REF="$in_ref"
    ( umask 077; printf 'SB_REF=%s\nSB_TOKEN=%s\n' "$SB_REF" "$SB_TOKEN" > "$SB_FILE" )
    PAYMENTS_CHANGED=1
    ok "Supabase project $SB_REF"
  elif [ -n "$SB_REF" ]; then
    # the saved token must still work: the PayPal secret typed below reaches Supabase only with it
    sb_ok "https://api.supabase.com/v1/projects/$SB_REF" \
      || fail "the saved Supabase access token no longer works for $SB_REF — run again, type the Project ID and a new token (docs/DEPLOY.md, section 13, screen 1)."
    ok "Supabase project unchanged ($SB_REF)"
  fi

  if [ -n "$SB_REF" ]; then
    echo "  PayPal keys: developer.paypal.com → Apps & Credentials → Live → your app (REST API) — not the client-id in a PayPal button code."
    pp_enter="later"; [ -n "$PP_ID" ] && pp_enter="keep the saved keys"
    read -r -p "  PayPal Client ID (Enter = $pp_enter): " in_id || in_id=""
    in_id="$(printf '%s' "$in_id" | tr -d ' \r\n')"
    if [ -n "$in_id" ]; then
      [[ "$in_id" =~ ^[A-Za-z0-9_-]{20,200}$ ]] || fail "that is not a PayPal Client ID (letters, digits, - and _ only)."
      read -r -s -p "  PayPal Secret (hidden while you type): " in_secret || in_secret=""
      echo
      in_secret="$(printf '%s' "$in_secret" | tr -d ' \r\n')"
      [[ "$in_secret" =~ ^[A-Za-z0-9_-]{20,200}$ ]] || fail "that is not a PayPal Secret — run again with PAYPAL_SETUP=1."
      read -r -p "  live or sandbox (test money) [live]: " in_env || in_env=""
      in_env="$(printf '%s' "$in_env" | tr '[:upper:]' '[:lower:]' | tr -d ' \r\n')"
      [ "$in_env" = sandbox ] && in_env=sandbox || in_env=live
      if [ "$in_id" != "$PP_ID" ] || [ "$in_env" != "$PP_ENV" ]; then PP_WEBHOOK=""; fi   # other keys: other webhook
      PP_ID="$in_id"; PP_SECRET="$in_secret"; PP_ENV="$in_env"
      if [ -z "$(pp_token)" ]; then
        # the client-id of a "PayPal button" code (BAA…) has no secret and cannot run the payment server
        [[ "$PP_ID" == BAA* ]] && fail "PayPal refused these keys: this Client ID (BAA…) is the one of a PayPal button code. Use the Client ID and Secret of your app: developer.paypal.com → Apps & Credentials → Live → your app (docs/DEPLOY.md, section 13, screen 2). Run again and press Enter at the Supabase question."
        fail "PayPal refused these keys in $PP_ENV mode — check the Client ID, the Secret and live/sandbox, then run again (Enter at the Supabase question keeps the project)."
      fi
      ok "PayPal keys accepted ($PP_ENV)"
    else
      [ -n "$PP_ID" ] && ok "PayPal keys unchanged ($PP_ENV)" || warn "no PayPal keys yet: the payment server waits for them (PAYPAL_SETUP=1 later)"
    fi
  else
    ok "payments by hand in the platform panel (Supabase and PayPal skipped)"
  fi
elif [ -n "$SB_REF" ]; then
  ok "payment server on Supabase $SB_REF${PP_ID:+, PayPal $PP_ENV} — to change it: PAYPAL_SETUP=1"
else
  ok "payments by hand in the platform panel — for PayPal payments: PAYPAL_SETUP=1"
fi
BILLING_URL=""
if [ -n "$SB_REF" ] && [ -n "$SB_TOKEN" ]; then
  # GitHub Actions deploys the payment server and builds the website with its address
  BILLING_URL="https://$SB_REF.supabase.co/functions/v1/billing"
  if [ "$PAYMENTS_CHANGED" = 1 ] || ! grep -q '^SUPABASE_ACCESS_TOKEN' <<<"$SECRETS"; then
    printf '%s' "$SB_TOKEN" | gh secret set SUPABASE_ACCESS_TOKEN -R "$REPO"
  fi
  GH_VARS="$(gh variable list -R "$REPO" 2>/dev/null || true)"
  if ! grep -qE "^SUPABASE_PROJECT_REF[[:space:]]+$SB_REF([[:space:]]|$)" <<<"$GH_VARS"; then
    gh variable set SUPABASE_PROJECT_REF -R "$REPO" --body "$SB_REF"
    PAYMENTS_CHANGED=1
  fi
  if ! grep -qE "^BILLING_URL[[:space:]]+$BILLING_URL([[:space:]]|$)" <<<"$GH_VARS"; then
    gh variable set BILLING_URL -R "$REPO" --body "$BILLING_URL"
    PAYMENTS_CHANGED=1
  fi
  # GitHub turns off daily workflows in a repository without new commits for 60 days: turn the wake-up on again
  gh workflow enable keepalive.yml -R "$REPO" >/dev/null 2>&1 || true
  ok "GitHub Actions knows the payment server: $BILLING_URL"
fi

# ── 3. push the release ───────────────────────────────────────────────────────
step 3/6 "Push to GitHub"
mkdir -p "$WORK"
[ -d "$WORK/.git" ] || git -C "$WORK" init -q -b main
git -C "$WORK" config user.name  >/dev/null 2>&1 || git -C "$WORK" config user.name "$GH_NAME"
git -C "$WORK" config user.email >/dev/null 2>&1 || git -C "$WORK" config user.email "${GH_ID}+${GH_LOGIN}@users.noreply.github.com"
if gitgh fetch -q "https://github.com/$REPO.git" main 2>/dev/null; then
  git -C "$WORK" reset -q --soft FETCH_HEAD   # continue from what GitHub already has
fi
if [ "$SRC" != "$WORK" ]; then
  rsync -a --delete \
    --exclude .git --exclude node_modules --exclude .next --exclude out --exclude .release --exclude .firebase \
    "$SRC/" "$WORK/"
fi
git -C "$WORK" add -A
NEW_COMMIT=0
if git -C "$WORK" diff --cached --quiet; then
  ok "no code changes since the last release"
else
  git -C "$WORK" commit -q -m "Release $(date '+%Y-%m-%d %H:%M')"
  NEW_COMMIT=1
  ok "committed $(git -C "$WORK" rev-parse --short HEAD)"
fi
gitgh push -q "https://github.com/$REPO.git" HEAD:main || fail "GitHub refused the upload (the workflow permission is needed)."
SHA="$(git -C "$WORK" rev-parse HEAD)"
ok "github.com/$REPO @ ${SHA:0:7}"

# ── 4. wait for GitHub Actions ────────────────────────────────────────────────
step 4/6 "GitHub Actions build (about 10 minutes)"
run_for_commit() { gh run list -R "$REPO" --workflow build.yml --commit "$SHA" --limit 1 --json databaseId -q '.[0].databaseId' 2>/dev/null || true; }
RUN_ID=""
if [ "$PAYMENTS_CHANGED" = 1 ] && [ "$NEW_COMMIT" = 0 ]; then
  # same code, new payment settings: build again so the website and the payment server get them
  before="$(run_for_commit)"
  gh workflow run build.yml -R "$REPO" --ref main >/dev/null 2>&1 || true
  for _ in $(seq 1 36); do
    sleep 5
    RUN_ID="$(run_for_commit)"
    [ -n "$RUN_ID" ] && [ "$RUN_ID" != "$before" ] && break
    RUN_ID=""
  done
  if [ -n "$RUN_ID" ]; then ok "new build $RUN_ID for the payment settings"
  else warn "no new build started: the website keeps its old payment settings until the next release"; fi
fi
# the last successful build still fits when only this script or the guide changed since it: no new wait
LAST="$( [ -n "$RUN_ID" ] || [ "$PAYMENTS_CHANGED" = 1 ] || gh run list -R "$REPO" --workflow build.yml --branch main --status success --limit 1 --json databaseId,headSha -q '.[0] | "\(.databaseId) \(.headSha)"' 2>/dev/null || true)"
if [ -n "$LAST" ] && [ "$LAST" != "null null" ]; then
  LAST_ID="${LAST%% *}"
  LAST_SHA="${LAST##* }"
  if git -C "$WORK" cat-file -e "${LAST_SHA}^{commit}" 2>/dev/null; then
    changed="$(git -C "$WORK" diff --name-only "$LAST_SHA" "$SHA" 2>/dev/null || echo "?")"
    fresh="$(gh api "repos/$REPO/actions/runs/$LAST_ID/artifacts" -q '[.artifacts[] | select(.name == "web-admin" and .expired == false)] | length' 2>/dev/null || echo 0)"
    if [ "$fresh" = "1" ] && ! grep -qvE '^(scripts|docs)/|^$' <<<"$changed"; then
      RUN_ID="$LAST_ID"
      ok "only the deploy script or the guide changed: using the finished build $RUN_ID"
    fi
  fi
fi
[ -n "$RUN_ID" ] || for _ in $(seq 1 36); do
  RUN_ID="$(run_for_commit)"
  [ -n "$RUN_ID" ] && break
  sleep 5
done
if [ -z "$RUN_ID" ]; then   # nothing new was pushed: build this commit again
  gh workflow run build.yml -R "$REPO" --ref main >/dev/null 2>&1 || true
  for _ in $(seq 1 24); do
    sleep 5
    RUN_ID="$(run_for_commit)"
    [ -n "$RUN_ID" ] && break
  done
fi
[ -n "$RUN_ID" ] || fail "no build started — open github.com/$REPO/actions; if GitHub asks, enable the workflows, then run this again."
echo "  Keep Termux open until \"Done.\" — if Android stops it, run the same command again: it continues from here."
gh run watch "$RUN_ID" -R "$REPO" --interval 20 || true
gh run view "$RUN_ID" -R "$REPO" --json jobs -q '.jobs[] | "  • \(.name): \(.conclusion)"' || true
if [ -n "$SB_REF" ]; then
  pay_job="$(gh run view "$RUN_ID" -R "$REPO" --json jobs -q '.jobs[] | select(.name | startswith("Payment server")) | "\(.databaseId) \(.conclusion)"' 2>/dev/null | head -n1 || true)"
  if [ "${pay_job##* }" = failure ]; then
    warn "the payment server was not deployed to Supabase this time. Usual cause: the Supabase access token expired or lacks Full access — make a new one (docs/DEPLOY.md, section 13, screen 1) and run again with PAYPAL_SETUP=1. GitHub says:"
    { gh run view -R "$REPO" --job "${pay_job%% *}" --log-failed 2>/dev/null || true; } \
      | cut -f3- | sed -E 's/^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9:.]+Z ?//' | grep -v -E '^[[:space:]]*$' \
      | tail -n 12 | sed 's/^/      /' || true
  fi
fi

REL="$WORK/.release"
rm -rf "$REL"
mkdir -p "$REL"
for a in web-admin web-store android; do
  if gh run download "$RUN_ID" -R "$REPO" -n "$a" -D "$REL/$a" >/dev/null 2>&1; then ok "downloaded $a"
  else warn "$a is missing — that part of the build failed; details: gh run view $RUN_ID -R $REPO --log-failed"; fi
done
[ -f "$REL/web-admin/index.html" ] || fail "the website build is missing, nothing was published."
if [ -z "$(find "$REL/android" -name '*.apk' 2>/dev/null)" ]; then
  # GitHub shows build logs only to signed-in users: print the reason here
  warn "why the Android build failed:"
  { gh run view "$RUN_ID" -R "$REPO" --log-failed 2>/dev/null || true; } \
    | cut -f3- | sed -E 's/^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9:.]+Z ?//' \
    | grep -E -A8 '^\* What went wrong:|^e: |AAPT: error|: Error: |^ERROR:' \
    | grep -v -E '^\* (Try|Get more help|Exception is)|^> (Run with|Get more help)|^--$|^[[:space:]]*$' \
    | head -n 30 | sed 's/^/      /' || true
fi

# ── 5. Firebase ───────────────────────────────────────────────────────────────
step 5/6 "Firebase ($PROJECT)"
cd "$WORK"
firebase login:use "$FB_EMAIL" >/dev/null 2>&1 || true   # this folder keeps using that account; other projects keep theirs
fb() { firebase "$@" --project "$PROJECT" --account "$FB_EMAIL"; }
quoted="$(printf '%s' "$owners" | sed "s/,/', '/g")"
sed -i "s|^\( *let owners = \)\[.*\];|\1['$quoted'];|" firebase/firestore.rules
grep -qF "let owners = ['$quoted'];" firebase/firestore.rules || fail "could not write the owners into firebase/firestore.rules"

if ! grep -q "$STORE_SITE" <<<"$(fb hosting:sites:list 2>/dev/null || true)"; then
  fb hosting:sites:create "$STORE_SITE" --app "$STORE_WEBAPP_ID"
  ok "storefront site created: $STORE_SITE"
else
  ok "storefront site exists"
fi

rm -rf out
cp -R "$REL/web-admin" out
cp -R "$REL/web-store/." storefront/public/
FINGERPRINT="$(find "$REL/android" -name signing-sha256.txt -exec cat {} \; 2>/dev/null | tr -d '[:space:]' || true)"
if [ -z "$FINGERPRINT" ] && [ -f "$KEYS/upload.p12" ]; then
  FINGERPRINT="$(openssl pkcs12 -in "$KEYS/upload.p12" -nokeys -passin "pass:$(head -n1 "$KEYS/password.txt")" 2>/dev/null \
    | openssl x509 -noout -fingerprint -sha256 | cut -d= -f2 || true)"
fi
if [[ "$FINGERPRINT" =~ ^([0-9A-F]{2}:){31}[0-9A-F]{2}$ ]]; then
  sed -i "s/REPLACE_WITH_YOUR_RELEASE_KEY_SHA256_FINGERPRINT/$FINGERPRINT/" out/.well-known/assetlinks.json
  ok "app links tied to the signing key ${FINGERPRINT:0:11}…"
else
  warn "signing fingerprint unknown — links to the site will open in the browser instead of the app"
fi

fb deploy --only auth --non-interactive \
  || warn "e-mail sign-in was not switched on automatically — Firebase console → Authentication → Get started → Email/Password → Enable → Save"

# the billing robot: the Firebase account the payment server writes the paid months with (rules: isBillingRobot)
API_KEY="$(sed -n 's/.*apiKey: "\(AIza[0-9A-Za-z_-]*\)".*/\1/p' src/lib/firebase.ts | head -n1)"
idtk() {   # $1 = accounts:signUp | accounts:signInWithPassword; the JSON body (with the password) on stdin
  curl -sS -m 30 -H 'Content-Type: application/json' -H "Referer: https://$ADMIN_SITE.web.app/" --data-binary @- \
    "https://identitytoolkit.googleapis.com/v1/$1?key=$API_KEY" 2>/dev/null || true
}
json_get() { node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const v=process.argv[1].split(".").reduce((o,k)=>o?.[k],JSON.parse(s));process.stdout.write(v==null?"":String(v))}catch{}})' "$1"; }
robot_body() { printf '{"email":"%s","password":"%s","returnSecureToken":true}' "$RB_EMAIL" "$RB_PASSWORD"; }
if [ -n "$SB_REF" ] && [ -n "$API_KEY" ]; then
  if [ -n "$RB_UID" ] && [ "$(robot_body | idtk accounts:signInWithPassword | json_get localId)" = "$RB_UID" ]; then
    ok "billing robot ready"
  else
    RB_EMAIL="billing-robot-$(openssl rand -hex 4)@robot.$PROJECT.firebaseapp.com"
    RB_PASSWORD="$(openssl rand -hex 24)"
    resp="$(robot_body | idtk accounts:signUp)"
    RB_UID="$(printf '%s' "$resp" | json_get localId)"
    if [[ "$RB_UID" =~ ^[A-Za-z0-9]{10,128}$ ]]; then
      ( umask 077; printf 'RB_EMAIL=%s\nRB_PASSWORD=%s\nRB_UID=%s\n' "$RB_EMAIL" "$RB_PASSWORD" "$RB_UID" > "$ROBOT_FILE" )
      ok "billing robot created"
    else
      warn "the billing robot was not created ($(printf '%s' "$resp" | json_get error.message)) — payments by hand until the next run"
      RB_UID=""; RB_EMAIL=""; RB_PASSWORD=""
    fi
  fi
fi
if [ -n "$RB_UID" ]; then
  sed -i "s|^\( *let robot = \)\[.*\];|\1['$RB_UID'];|" firebase/firestore.rules
  grep -qF "let robot = ['$RB_UID'];" firebase/firestore.rules || fail "could not write the billing robot into firebase/firestore.rules"
fi
fb deploy --only firestore --non-interactive   # turns on Firestore and creates the database the first time

# the payment server's settings → Supabase's secrets (straight from here, never through GitHub)
setup_payments() {
  [ -n "$SB_REF" ] && [ -n "$SB_TOKEN" ] || { ok "payment server: not set up (payments by hand)"; return 0; }
  local webhook_url="$BILLING_URL/paypal-webhook" tok hooks body code cfg
  if [ -n "$PP_SECRET" ] && [ -z "$PP_WEBHOOK" ]; then   # PayPal tells the server about every payment (backup to the app's own check)
    tok="$(pp_token || true)"
    if [ -n "$tok" ]; then
      hooks="$(hdr_curl "Authorization: Bearer $tok" "$(pp_api)/v1/notifications/webhooks" 2>/dev/null || true)"
      PP_WEBHOOK="$(printf '%s' "$hooks" | WURL="$webhook_url" node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const h=(JSON.parse(s).webhooks||[]).find(w=>w.url===process.env.WURL);process.stdout.write(h?h.id:"")}catch{}})')"
      if [ -z "$PP_WEBHOOK" ]; then
        body="{\"url\":\"$webhook_url\",\"event_types\":[{\"name\":\"CHECKOUT.ORDER.APPROVED\"},{\"name\":\"PAYMENT.CAPTURE.COMPLETED\"},{\"name\":\"PAYMENT.CAPTURE.REFUNDED\"},{\"name\":\"PAYMENT.CAPTURE.REVERSED\"}]}"
        PP_WEBHOOK="$(hdr_curl "Authorization: Bearer $tok" -H 'Content-Type: application/json' -d "$body" "$(pp_api)/v1/notifications/webhooks" 2>/dev/null | json_get id || true)"
      fi
    fi
    if [[ "$PP_WEBHOOK" =~ ^[A-Za-z0-9_-]{6,64}$ ]]; then ok "PayPal webhook: $PP_WEBHOOK"
    else PP_WEBHOOK=""; warn "the PayPal webhook was not created (payments still work from the app); to retry: PAYPAL_SETUP=1"; fi
  fi
  [ -n "$PP_ID" ] && ( umask 077; printf 'PP_ID=%s\nPP_ENV=%s\nPP_WEBHOOK=%s\n' "$PP_ID" "$PP_ENV" "$PP_WEBHOOK" > "$PAYPAL_FILE" )
  body="$(PROJECT="$PROJECT" API_KEY="$API_KEY" RB_EMAIL="$RB_EMAIL" RB_PASSWORD="$RB_PASSWORD" PP_ID="$PP_ID" PP_ENV="$PP_ENV" \
    PP_WEBHOOK="${PP_WEBHOOK:-none}" PP_SECRET="$PP_SECRET" OWNERS="$owners" BROWSER="https://$PROJECT.firebaseapp.com" node -e '
      const e = process.env;
      const list = [["FIREBASE_PROJECT_ID", e.PROJECT], ["FIREBASE_API_KEY", e.API_KEY], ["BILLING_ROBOT_EMAIL", e.RB_EMAIL],
        ["BILLING_ROBOT_PASSWORD", e.RB_PASSWORD], ["PAYPAL_CLIENT_ID", e.PP_ID], ["PAYPAL_ENV", e.PP_ENV], ["PAYPAL_WEBHOOK_ID", e.PP_WEBHOOK],
        ["PLATFORM_OWNERS", e.OWNERS], ["BROWSER_URL", e.BROWSER], ["PAYPAL_CLIENT_SECRET", e.PP_SECRET]];
      process.stdout.write(JSON.stringify(list.filter(([, v]) => v).map(([name, value]) => ({ name, value }))));')"
  code="$(printf '%s' "$body" | sb_api -X POST -H 'Content-Type: application/json' --data-binary @- -o /dev/null -w '%{http_code}' \
    "https://api.supabase.com/v1/projects/$SB_REF/secrets" 2>/dev/null || true)"
  if [[ "$code" =~ ^20[0-9]$ ]]; then ok "payment server settings saved in Supabase${PP_SECRET:+ (with the PayPal secret)}"
  else warn "Supabase refused the payment server's settings (HTTP ${code:-none}) — check the access token: PAYPAL_SETUP=1"; return 0; fi
  # the function itself is deployed by GitHub Actions (job "Payment server")
  for _ in 1 2 3 4; do
    cfg="$(curl -sS -m 30 -X POST "$BILLING_URL" -H 'Content-Type: application/json' -d '{"action":"config"}' 2>/dev/null || true)"
    grep -q '"ready":true' <<<"$cfg" && break
    sleep 8
  done
  if grep -q '"ready":true' <<<"$cfg"; then ok "payment server ready: PayPal $PP_ENV"
  elif grep -q '"ready":false' <<<"$cfg"; then warn "the payment server runs but cannot take PayPal payments yet (PayPal keys or billing robot missing): PAYPAL_SETUP=1"
  else warn "the payment server does not answer yet — GitHub Actions deploys it (job \"Payment server\"): github.com/$REPO/actions"; fi
}
setup_payments

fb deploy --only hosting --non-interactive -m "release ${SHA:0:7}"
git -C "$WORK" checkout -q -- firebase/firestore.rules   # keep the owners out of the repository copy

# ── 6. apps to install ────────────────────────────────────────────────────────
step 6/6 "Apps"
# the Windows program is the largest download: fetched only now, when everything else is published
if gh run download "$RUN_ID" -R "$REPO" -n windows -D "$REL/windows" >/dev/null 2>&1; then ok "downloaded windows"
else warn "the Windows program was not downloaded — on a computer: github.com/$REPO/actions/runs/$RUN_ID → Artifacts → windows"; fi
if [ -d "$DOWNLOAD" ]; then
  mkdir -p "$OUT"
  ver="$(date '+%Y%m%d-%H%M')"
  while IFS= read -r f; do
    case "$f" in
      *.apk) cp -f "$f" "$OUT/matjar1-$ver.apk" ;;
      *.aab) cp -f "$f" "$OUT/matjar1-$ver-google-play.aab" ;;
      *.exe) cp -f "$f" "$OUT/$(basename "$f")" ;;
    esac
  done < <(find "$REL/android" "$REL/windows" -type f \( -name '*.apk' -o -name '*.aab' -o -name '*.exe' \) 2>/dev/null)
  ok "in Download/matjar1:"
  find "$OUT" -maxdepth 1 -type f -newer "$REL" -printf '      %f\n'
else
  warn "no access to /sdcard — run termux-setup-storage once; the files are in $REL"
fi

printf '\n\033[1;32mDone.\033[0m\n'
printf '  Shop (website, Android app, Windows program): https://%s.web.app\n' "$ADMIN_SITE"
printf '  Store page (pictures, videos, prices):        https://%s.web.app/store\n' "$ADMIN_SITE"
printf '  Public storefront:                            https://%s.web.app\n' "$STORE_SITE"
printf '  Subscribers, prices, payments by hand:        the Platform page in the app (owner only)\n'
printf '  First time: open the shop site → "Create the owner account" with %s,\n' "${list[0]}"
printf '  tap the link in the confirmation e-mail, then choose an empty or a demo store.\n'
