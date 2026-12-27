/**
 * Both halves of the browser system, in one container.
 *
 *   proxy.mjs   :3128  every browser's ONLY route out, filtered and logged
 *   router.mjs  :8080  /u/<slot>/<key>/ -> the right browser's screen,
 *                      plus /search, which is how searches become visible
 *                      without decrypting anybody's TLS
 *
 * One container because they are two ends of the same job and share a trust
 * position: the mediator between caged browsers and everything else. Neither
 * holds a database connection — both talk to casino-www for that.
 */
import "./proxy.mjs";
import "./router.mjs";
