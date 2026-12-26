#!/usr/bin/env bash
# ──────────────────────────────────────────────────────────────────────────────
#  matjar1 — publish everything from Termux, in one command
#
#   1. installs what is missing (git, gh, node, rsync, openssl, firebase-tools)
#   2. signs in to GitHub, creates the Android signing key once and stores it
#      as GitHub secrets
#   3. pushes this release to github.com/zayntahiri1-netizen/matjar2
#   4. waits for GitHub Actions to build the admin site, the public storefront,
#      the Android APK/AAB and the Windows program
#   5. publishes with the Firebase CLI: Firestore database (created on the first
#      run, in Madrid — see firebase.json) + security rules, e-mail sign-in,
#      the admin site and the storefront
#   6. copies the APK, AAB and EXE to Download/matjar1
#
#  Run:   bash scripts/termux-deploy.sh
#  Optional environment:
#    ADMIN_EMAILS="a@x.com,b@y.com"  accounts allowed into the shop's data
#                                    (default: the Google account signed in to
#                                    the Firebase CLI; remembered for next time)
#    GH_TOKEN=...                    use this GitHub token instead of `gh auth login`
#  Safe to run again for every new version: finished set-up steps are skipped.
#  Messages are in English because Termux does not draw Arabic text correctly.
# ──────────────────────────────────────────────────────────────────────────────
set -euo pipefail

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
if [ ${#need[@]} -gt 0 ]; then pkg install -y "${need[@]}"; fi
if ! command -v openssl >/dev/null 2>&1; then pkg install -y openssl-tool 2>/dev/null || pkg install -y openssl; fi
if ! command -v firebase >/dev/null 2>&1; then npm install -g firebase-tools; fi
ok "git $(git --version | awk '{print $3}') · node $(node -v) · firebase $(firebase --version 2>/dev/null | tail -n1)"

# ── 2. GitHub + Android signing key ───────────────────────────────────────────
step 2/6 "GitHub and the Android signing key"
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

mkdir -p "$KEYS" && chmod 700 "$KEYS"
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
if git -C "$WORK" diff --cached --quiet; then
  ok "no code changes since the last release"
else
  git -C "$WORK" commit -q -m "Release $(date '+%Y-%m-%d %H:%M')"
  ok "committed $(git -C "$WORK" rev-parse --short HEAD)"
fi
gitgh push -q "https://github.com/$REPO.git" HEAD:main || fail "GitHub refused the upload (the workflow permission is needed)."
SHA="$(git -C "$WORK" rev-parse HEAD)"
ok "github.com/$REPO @ ${SHA:0:7}"

# ── 4. wait for GitHub Actions ────────────────────────────────────────────────
step 4/6 "GitHub Actions build (about 10 minutes)"
run_for_commit() { gh run list -R "$REPO" --workflow build.yml --commit "$SHA" --limit 1 --json databaseId -q '.[0].databaseId' 2>/dev/null || true; }
RUN_ID=""
for _ in $(seq 1 36); do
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
gh run watch "$RUN_ID" -R "$REPO" --interval 20 || true
gh run view "$RUN_ID" -R "$REPO" --json jobs -q '.jobs[] | "  • \(.name): \(.conclusion)"' || true

REL="$WORK/.release"
rm -rf "$REL"
mkdir -p "$REL"
for a in web-admin web-store android windows; do
  if gh run download "$RUN_ID" -R "$REPO" -n "$a" -D "$REL/$a" >/dev/null 2>&1; then ok "downloaded $a"
  else warn "$a is missing — that part of the build failed; details: gh run view $RUN_ID -R $REPO --log-failed"; fi
done
[ -f "$REL/web-admin/index.html" ] || fail "the website build is missing, nothing was published."

# ── 5. Firebase ───────────────────────────────────────────────────────────────
step 5/6 "Firebase ($PROJECT)"
cd "$WORK"
fb_email() { { firebase login:list 2>/dev/null || true; } | sed -n 's/.*Logged in as \([^[:space:]]*\).*/\1/p' | head -n1; }
FB_EMAIL="$(fb_email)"
if [ -z "$FB_EMAIL" ]; then
  echo "  Sign in to Firebase with the Google account that owns the project:"
  echo "  answer n to the two questions, open the link, choose the account, allow,"
  echo "  check that the session ID matches, then copy the authorization code and paste it here."
  firebase login --no-localhost
  FB_EMAIL="$(fb_email)"
fi
[ -n "$FB_EMAIL" ] || fail "not signed in to Firebase."
ok "Firebase account: $FB_EMAIL"

# owners of the shop's data → firestore.rules (kept out of the public repository)
if [ -n "${ADMIN_EMAILS:-}" ]; then owners="$ADMIN_EMAILS"
elif [ -s "$KEYS/owners" ]; then owners="$(cat "$KEYS/owners")"
else owners="$FB_EMAIL"; fi
owners="$(printf '%s' "$owners" | tr '[:upper:]' '[:lower:]' | tr ';' ',' | tr -d ' \r\n' | sed 's/,,*/,/g; s/^,//; s/,$//')"
IFS=',' read -ra list <<<"$owners"
[ ${#list[@]} -gt 0 ] || fail "no owner e-mail — set ADMIN_EMAILS=\"you@gmail.com\" and run again."
for e in "${list[@]}"; do
  [[ "$e" =~ ^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$ ]] || fail "not an e-mail address: $e"
done
printf '%s\n' "$owners" > "$KEYS/owners" && chmod 600 "$KEYS/owners"
quoted="$(printf '%s' "$owners" | sed "s/,/', '/g")"
sed -i "s|^\( *let owners = \)\[.*\];|\1['$quoted'];|" firebase/firestore.rules
grep -qF "let owners = ['$quoted'];" firebase/firestore.rules || fail "could not write the owners into firebase/firestore.rules"
ok "accounts allowed into the shop's data: ${owners//,/, }"

if ! grep -q "$STORE_SITE" <<<"$(firebase hosting:sites:list --project "$PROJECT" 2>/dev/null || true)"; then
  firebase hosting:sites:create "$STORE_SITE" --app "$STORE_WEBAPP_ID" --project "$PROJECT"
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

firebase deploy --only firestore --project "$PROJECT" --non-interactive   # turns on Firestore and creates the database the first time
firebase deploy --only auth --project "$PROJECT" --non-interactive \
  || warn "e-mail sign-in was not switched on automatically — Firebase console → Authentication → Get started → Email/Password → Enable → Save"
firebase deploy --only hosting --project "$PROJECT" --non-interactive -m "release ${SHA:0:7}"
git -C "$WORK" checkout -q -- firebase/firestore.rules   # keep the owners out of the repository copy

# ── 6. apps to install ────────────────────────────────────────────────────────
step 6/6 "Apps"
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
printf '  Public storefront:                            https://%s.web.app\n' "$STORE_SITE"
printf '  First time: open the shop site → "Create the owner account" with %s,\n' "${list[0]}"
printf '  tap the link in the confirmation e-mail, then choose an empty or a demo store.\n'
