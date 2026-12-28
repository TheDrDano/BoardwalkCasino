# The pool's browser image: LinuxServer's Chromium plus the one tool it is
# missing.
#
# =============================================================================
# WHY THIS IMAGE EXISTS AT ALL: CHROMIUM DOES NOT READ THE SYSTEM TRUST STORE.
# =============================================================================
#
# This host re-signs outbound HTTPS (Norton), so every site the browser visits
# presents a Norton-issued certificate. The init hook installs that CA into the
# system trust store, which is enough for curl and anything else using OpenSSL
# — and does nothing at all for Chromium, which keeps its own NSS database.
#
# The symptom was every HTTPS page failing with ERR_CERT_AUTHORITY_INVALID
# (net_error -202) and the address bar reading "Not secure" everywhere. It looks
# like a problem with whichever site you happen to be on, which is why it got
# blamed on the search engine.
#
# Populating that database needs `certutil` from libnss3-tools, which the
# upstream image does not carry and the container cannot install for itself —
# it has no route to the internet by design. So it is baked in here, once, at
# build time, where there IS a network.
#
# The alternative was --ignore-certificate-errors, which would make every site
# on the internet unverifiable in order to trust one CA. That is not a trade
# worth making in a browser handed to other people.
FROM lscr.io/linuxserver/chromium:latest

# The build runs through the same interception, so apt needs the CA before it
# can fetch over https.
COPY certs/ /tmp/build-certs/
RUN set -eux; \
    if [ -s /tmp/build-certs/interception-ca.crt ]; then \
      install -m 644 /tmp/build-certs/interception-ca.crt \
        /usr/local/share/ca-certificates/interception-ca.crt; \
      update-ca-certificates; \
    fi; \
    apt-get update; \
    apt-get install -y --no-install-recommends libnss3-tools; \
    rm -rf /var/lib/apt/lists/* /tmp/build-certs; \
    certutil --version >/dev/null 2>&1 || command -v certutil

# Called from the init hook at startup and from the agent after it emptied the browser.
COPY browser/trust-ca.sh /usr/local/bin/boardwalk-trust-ca
RUN chmod +x /usr/local/bin/boardwalk-trust-ca
