/**
 * Stands in for the `server-only` package when the engines are run by the test
 * harness. See tsconfig.test.json.
 *
 * The real package throws on import outside a React Server Component, which is
 * exactly what we want in the app and exactly what stops a plain-node test from
 * importing an engine.
 */
export {};
