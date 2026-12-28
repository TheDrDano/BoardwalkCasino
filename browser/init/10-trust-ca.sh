#!/usr/bin/with-contenv bash
# Startup half of the CA install. The other half runs every time the browser is emptied.
#
# Both call the same script so they cannot drift: see
# /usr/local/bin/boardwalk-trust-ca, baked into the image because Chromium reads
# its roots from an NSS database that emptying destroys.
#
# Installing this CA means TLS from this browser is NOT end-to-end private: the
# host's antivirus is decrypting it. That is already true of every outbound
# connection on this machine. It must never become a reason to turn verification
# off instead -- --ignore-certificate-errors would make every site on the
# internet unverifiable, including a hostile one.

exec /usr/local/bin/boardwalk-trust-ca
