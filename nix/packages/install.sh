#!/bin/sh
set -eu

# The collector the binaries report to, which this script reports one
# install_script event to as well. A test holds these to the constants of
# looprail/internal/telemetry.
telemetry_endpoint=https://looprails.io/t/v1
telemetry_header=X-Looprail-Telemetry
telemetry_key=70c685d238cc9ec7229e557a8de7b0d25527b1a402805251
telemetry_website=2029b811-1b84-40f0-8bb9-dd904f2407a9
telemetry_hostname=looprail
telemetry_docs=https://looprails.io/guide/#telemetry

# lower prints its argument lower-cased, with the white space at its ends
# trimmed, as the binary's strings.TrimSpace does.
lower() {
  v=$1
  v=${v#"${v%%[![:space:]]*}"}
  v=${v%"${v##*[![:space:]]}"}
  printf '%s' "$v" | tr '[:upper:]' '[:lower:]'
}

# report sends the install_script event with os, arch and the outcome $1,
# and says so. curl sends it in the background, within 2 s, its output and
# its failure dropped, so nothing it does changes the install. It sends
# nothing under LOOPRAIL_TELEMETRY=off, 0 or false or DO_NOT_TRACK=1 or true,
# and keeps no ID.
report() {
  case "$(lower "${LOOPRAIL_TELEMETRY:-}")" in off|0|false) return 0 ;; esac
  case "$(lower "${DO_NOT_TRACK:-}")" in 1|true) return 0 ;; esac
  body='[{"type":"event","payload":{"website":"'"$telemetry_website"'","hostname":"'"$telemetry_hostname"'","url":"/install_script","name":"install_script","data":{"os":"'"$os"'","arch":"'"$arch"'","outcome":"'"$1"'"}}}]'
  echo "looprail: sent an anonymous install event (os, arch, outcome). LOOPRAIL_TELEMETRY=off turns it off: $telemetry_docs" >&2
  (curl -sS --max-time 2 -o /dev/null -A looprail/install-script \
    -H "Content-Type: application/json" -H "$telemetry_header: $telemetry_key" \
    --data-binary "$body" "${LOOPRAIL_TELEMETRY_URL:-$telemetry_endpoint}" \
    </dev/null >/dev/null 2>&1 &) >/dev/null 2>&1 || true
}

install_looprail() {
  # os and arch only name the platform in the event: which binary installs,
  # and which platform is refused, is the case on uname's own output below.
  case "$(uname -s)" in
    Linux) os=linux ;;
    Darwin) os=darwin ;;
    MINGW*|MSYS*|CYGWIN*|Windows_NT) os=windows ;;
    *) os=other ;;
  esac
  case "$(uname -m)" in
    x86_64|amd64) arch=amd64 ;;
    aarch64|arm64) arch=arm64 ;;
    *) arch=other ;;
  esac
  case "$(uname -s)/$(uname -m)" in
    Linux/x86_64) binary=looprail-linux-amd64 ;;
    Linux/aarch64|Linux/arm64) binary=looprail-linux-arm64 ;;
    Darwin/arm64) binary=looprail-darwin-arm64 ;;
    *) echo "Unsupported platform: $(uname -s) $(uname -m)" >&2; report unsupported_platform; exit 1 ;;
  esac

  destination="$HOME/.local/bin"
  mkdir -p "$destination"
  temp=$(mktemp -d "$destination/.looprail.XXXXXXXX")
  trap 'rm -rf "$temp"' EXIT
  cd "$temp"
  # The release holds each binary compressed, as $binary.gz. Its checksum is
  # the .gz's, checked before the binary is decompressed.
  asset="$binary.gz"
  base=https://github.com/SkyG-Org/Looprails/releases/latest/download
  curl -fsSLo "$asset" "$base/$asset" || { status=$?; report download_failed; exit "$status"; }
  curl -fsSLo SHA256SUMS "$base/SHA256SUMS" || { status=$?; report download_failed; exit "$status"; }
  awk -v name="$asset" '$2 == name { print $1 "  " name; count++ } END { exit count != 1 }' SHA256SUMS > selected.sha256 || { status=$?; report checksum_failed; exit "$status"; }
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum -c selected.sha256 || { status=$?; report checksum_failed; exit "$status"; }
  else
    shasum -a 256 -c selected.sha256 || { status=$?; report checksum_failed; exit "$status"; }
  fi
  gzip -dc "$asset" > "$binary" || { status=$?; echo "looprail: could not decompress $asset" >&2; exit "$status"; }
  chmod 755 "$binary"
  mv -f "$binary" "$destination/looprail"
  echo "Installed $destination/looprail"
  report installed
}

install_looprail
