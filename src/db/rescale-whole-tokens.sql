-- One-off rescale: 100 credits per token  ->  1 credit per token.
--
-- ============================================================================
-- RUN ONCE, AND ONLY ONCE. Running it twice divides every balance again.
-- ============================================================================
--
--   docker exec -i casino-db psql -U casino -d casino -v ON_ERROR_STOP=1 \
--     < src/db/rescale-whole-tokens.sql
--
-- Deliberately NOT a drizzle migration. Drizzle's chain describes the SCHEMA,
-- and replaying it into an empty database is verified on every rebuild — a
-- data rescale in that chain would be a no-op on a fresh database and a
-- catastrophe if it ever replayed on a live one. This is a data operation and
-- lives with the data operations.
--
-- ============================================================================
-- THE LEDGER INVARIANT IS REBUILT, NOT DIVIDED.
-- ============================================================================
--
-- `users.balance` must equal the sum of that user's `transactions.amount`.
-- Dividing both by 100 and rounding independently would break that: a hundred
-- rows each rounding up a half-credit puts the balance out by fifty.
--
-- So the transactions are rounded first, and then the balance is RECOMPUTED
-- from them. The invariant holds by construction rather than by luck, and the
-- reconciliation view on /admin will confirm it.

begin;

-- 1. The ledger itself. round(), not trunc() — trunc would bias every row down.
update transactions set amount = round(amount / 100.0);

-- 2. Balances rebuilt from the rounded ledger. This is the line that keeps the
--    invariant exact.
update users u
   set balance = coalesce((select sum(t.amount) from transactions t where t.user_id = u.id), 0);

-- 3. The running balance column, recomputed so the audit trail still reads
--    correctly row by row.
with running as (
  select id,
         sum(amount) over (partition by user_id order by created_at, id
                           rows between unbounded preceding and current row) as balance_after
    from transactions
)
update transactions t
   set balance_after = r.balance_after
  from running r
 where r.id = t.id;

-- 4. Lifetime counters and bet history. These are reporting figures, not the
--    ledger, so rounding each independently is fine.
update users set
  total_wagered = round(total_wagered / 100.0),
  total_won     = round(total_won / 100.0),
  biggest_win   = round(biggest_win / 100.0);

update bets set
  stake  = round(stake / 100.0),
  payout = round(payout / 100.0),
  profit = round(profit / 100.0);

-- 5. Table limits and stakes.
update game_configs set
  min_bet = greatest(10, round(min_bet / 100.0)),
  max_bet = round(max_bet / 100.0);

update poker_tables set
  small_blind = greatest(1, round(small_blind / 100.0)),
  big_blind   = greatest(2, round(big_blind / 100.0)),
  min_buy_in  = round(min_buy_in / 100.0),
  max_buy_in  = round(max_buy_in / 100.0),
  rake_cap    = round(rake_cap / 100.0);

update blackjack_tables set
  min_bet = greatest(10, round(min_bet / 100.0)),
  max_bet = round(max_bet / 100.0);

update poker_seats set stack = round(stack / 100.0);

-- 6. Live-round bookkeeping and prize pools.
update crash_bets   set stake = round(stake / 100.0), payout = round(payout / 100.0);
update roulette_bets set stake = round(stake / 100.0), payout = round(payout / 100.0);

update crash_rounds    set total_wagered = round(total_wagered / 100.0),
                          total_paid    = round(total_paid / 100.0);
update roulette_rounds set total_wagered = round(total_wagered / 100.0),
                          total_paid    = round(total_paid / 100.0);

update sweepstakes set prize_pool = round(prize_pool / 100.0);

-- 7. Prove it before committing. If any balance disagrees with its ledger the
--    whole thing rolls back rather than leaving a half-rescaled database.
do $$
declare
  adrift integer;
begin
  select count(*) into adrift
    from users u
   where u.balance <> coalesce((select sum(t.amount) from transactions t where t.user_id = u.id), 0);

  if adrift > 0 then
    raise exception 'rescale aborted: % user(s) balance does not match ledger', adrift;
  end if;
end $$;

commit;
