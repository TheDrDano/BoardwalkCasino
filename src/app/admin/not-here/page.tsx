/**
 * The page every wrong-surface request lands on.
 *
 * `src/middleware.ts` rewrites here in both directions: the casino does not
 * exist on the operator hostname, and the operator panel does not exist on the
 * casino's. It is deliberately blank — a "you are on the wrong hostname"
 * message would confirm which hostnames exist.
 */
export const metadata = { robots: { index: false, follow: false } };

export default function NotHerePage() {
  return (
    <div className="flex min-h-dvh items-center justify-center px-4">
      <p className="text-sm font-bold text-ink-faint">Nothing here.</p>
    </div>
  );
}
