#!/bin/bash
# Puts this host's interception CA where Chromium will actually look.
#
# =============================================================================
# RUN AT STARTUP *AND* EVERY TIME THE BROWSER IS EMPTIED. BOTH, OR TLS BREAKS.
# =============================================================================
#
# Chromium keeps its trusted roots in an NSS database under /config/.pki, not in
# the system trust store. That directory is part of the profile, so emptying it
# agent destroys it along with the cookies and history -- which would leave the
# browser unable to verify any site at all until the container restarted, with
# ERR_CERT_AUTHORITY_INVALID on everything and no obvious cause.
#
# So this is a script rather than a few lines in the init hook: the agent calls
# it too, immediately after deleting, and it is safe to run any number of times.

set -uo pipefail

CA_SOURCE="${CA_SOURCE:-/certs/interception-ca.crt}"
NSSDB="${NSSDB:-/config/.pki/nssdb}"
NICKNAME="boardwalk-interception-ca"

if [[ ! -s "${CA_SOURCE}" ]]; then
  echo "[trust] no interception CA mounted - nothing to install"
  exit 0
fi

# The system store, for curl and anything else using OpenSSL.
if [[ -w /usr/local/share/ca-certificates ]]; then
  install -m 644 "${CA_SOURCE}" /usr/local/share/ca-certificates/interception-ca.crt 2>/dev/null || true
  update-ca-certificates >/dev/null 2>&1 || true
fi

if ! command -v certutil >/dev/null 2>&1; then
  echo "[trust] certutil missing - Chromium will reject every https site"
  exit 0
fi

mkdir -p "${NSSDB}"

# An empty password is the default for a desktop profile; Chromium expects it.
if [[ ! -f "${NSSDB}/cert9.db" ]]; then
  certutil -N -d "sql:${NSSDB}" --empty-password >/dev/null 2>&1 || true
fi

# Idempotent: drop any previous copy before adding, so re-running cannot pile
# up duplicate nicknames.
certutil -D -d "sql:${NSSDB}" -n "${NICKNAME}" >/dev/null 2>&1 || true

if certutil -A -d "sql:${NSSDB}" -t "C,," -n "${NICKNAME}" -i "${CA_SOURCE}" >/dev/null 2>&1; then
  echo "[trust] interception CA installed into Chromium's store"
else
  echo "[trust] FAILED to install the CA into Chromium's store"
fi

# The profile is owned by the unprivileged user the browser runs as.
chown -R "${PUID:-1000}:${PGID:-1000}" /config/.pki 2>/dev/null || true
