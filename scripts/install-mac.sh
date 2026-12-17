#!/usr/bin/env bash
# Installs Pi as a Mac app: `npm run install:mac` (or `bash scripts/install-mac.sh`) from a clone.
#
#   1. installs dependencies (`npm run setup`)
#   2. packages Pi.app for this Mac (`electron-forge package`) and ad-hoc signs it
#   3. copies it to /Applications, or ~/Applications when /Applications isn't writable
#   4. puts a .env in Pi's app-data folder: the repo's .env if there is one, else .env.example
#
# Safe to run again to update: it replaces only a Pi.app it installed (same bundle ID) and never
# overwrites an existing app-data .env.
#
# Flags:
#   --dmg         also write out/Pi.dmg (drag Pi into Applications) to copy to another Mac
#   --no-install  build only; don't copy to Applications or touch app-data
#   --skip-setup  don't reinstall dependencies (faster when node_modules is already current)
#
# Values below must match forge.config.ts and Electron's app-data folder for productName "Pi";
# test/support/mac-installer.test.ts checks them.
set -euo pipefail

APP_NAME="Pi"
BUNDLE_ID="dev.pi-sidecar.app"
APP_DATA="$HOME/Library/Application Support/$APP_NAME"
ENV_FILE=".env"

make_dmg=false
install_app=true
run_setup=true
for arg in "$@"; do
  case "$arg" in
    --dmg) make_dmg=true ;;
    --no-install) install_app=false ;;
    --skip-setup) run_setup=false ;;
    -h | --help) sed -n '2,17p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "Unknown option: $arg (try --help)" >&2; exit 2 ;;
  esac
done

say() { printf '\n==> %s\n' "$*"; }
fail() { printf '\nPi install stopped: %s\n' "$*" >&2; exit 1; }

[ "$(uname -s)" = "Darwin" ] || fail "this installer builds a macOS app; run it on a Mac."
command -v node >/dev/null || fail "Node.js isn't installed. Install Node 22 or 24 (https://nodejs.org), then run this again."
command -v npm >/dev/null || fail "npm isn't on PATH. It comes with Node.js."
node_major="$(node -p 'process.versions.node.split(".")[0]')"
[ "$node_major" -ge 22 ] || fail "Node $node_major is too old. Install Node 22 or newer, then run this again."

repo="$(cd "$(dirname "$0")/.." && pwd)"
cd "$repo"

case "$(uname -m)" in
  arm64) arch="arm64" ;;
  x86_64) arch="x64" ;;
  *) fail "unsupported Mac architecture: $(uname -m)" ;;
esac
built="$repo/out/$APP_NAME-darwin-$arch/$APP_NAME.app"

if $run_setup; then
  say "Installing dependencies (npm run setup)"
  npm run setup
fi

say "Building $APP_NAME.app for $arch"
rm -rf "$repo/out/$APP_NAME-darwin-$arch"
npx electron-forge package --platform darwin --arch "$arch"
[ -d "$built" ] || fail "the build finished but $built is missing."

say "Signing (ad hoc, for this Mac)"
codesign --force --deep --sign - "$built"
codesign --verify --deep "$built"

if $make_dmg; then
  say "Writing out/$APP_NAME.dmg"
  stage="$(mktemp -d)"
  trap 'rm -rf "$stage"' EXIT
  ditto "$built" "$stage/$APP_NAME.app"
  ln -s /Applications "$stage/Applications"
  cp "$repo/.env.example" "$stage/env.example.txt"
  hdiutil create -quiet -volname "$APP_NAME" -srcfolder "$stage" -ov -format UDZO "$repo/out/$APP_NAME.dmg"
  echo "Wrote $repo/out/$APP_NAME.dmg"
fi

if ! $install_app; then
  echo
  echo "Built $built (not installed: --no-install)."
  exit 0
fi

if [ -w /Applications ]; then dest_dir="/Applications"; else dest_dir="$HOME/Applications"; mkdir -p "$dest_dir"; fi
dest="$dest_dir/$APP_NAME.app"

if [ -e "$dest" ]; then
  existing_id="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$dest/Contents/Info.plist" 2>/dev/null || true)"
  [ "$existing_id" = "$BUNDLE_ID" ] || fail "$dest exists and isn't this Vibe Killer (bundle ID '${existing_id:-none}'). Move it aside, then run this again."
  if pgrep -f "$dest/Contents/MacOS/" >/dev/null; then
    say "Quitting the running $APP_NAME"
    osascript -e "quit app \"$dest\"" >/dev/null 2>&1 || true
    for _ in 1 2 3 4 5 6 7 8 9 10; do pgrep -f "$dest/Contents/MacOS/" >/dev/null || break; sleep 1; done
    pgrep -f "$dest/Contents/MacOS/" >/dev/null && fail "$APP_NAME is still running. Quit it, then run this again."
  fi
  rm -rf "$dest"
fi

say "Installing to $dest"
ditto "$built" "$dest"

mkdir -p "$APP_DATA"
if [ -f "$APP_DATA/$ENV_FILE" ]; then
  env_note="kept your existing $APP_DATA/$ENV_FILE"
elif [ -f "$repo/$ENV_FILE" ]; then
  cp "$repo/$ENV_FILE" "$APP_DATA/$ENV_FILE"
  chmod 600 "$APP_DATA/$ENV_FILE"
  env_note="copied the repo's .env to $APP_DATA/$ENV_FILE"
else
  cp "$repo/.env.example" "$APP_DATA/$ENV_FILE"
  chmod 600 "$APP_DATA/$ENV_FILE"
  env_note="created $APP_DATA/$ENV_FILE from .env.example: put your ANTHROPIC_API_KEY or OPENAI_API_KEY in it"
fi

cat <<EOF

Vibe Killer is installed: $dest
  .env: $env_note

Open it from Applications or Spotlight, or:
  open -a "$dest"
Try it without a key (demo mode):
  open -a "$dest" --env PI_FAKE_MODEL=1

Start it from Claude Code with /pi:start (it opens this app). Install the plugin once:
  claude plugin marketplace add "$repo"
  claude plugin install pi@pi-sidecar
EOF
