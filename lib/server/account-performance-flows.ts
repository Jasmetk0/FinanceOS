import type {DatabaseSync} from "node:sqlite";
type Row=Record<string,unknown>;
function byAccount(rows:Row[]){
 const grouped=new Map<string,Row[]>();
 for(const row of rows){
   const id=String(row.account_id);
   let list=grouped.get(id);if(!list){list=[];grouped.set(id,list);}
   list.push(row);
 }
 return grouped;
}

/** Fixed three SQL statements for all investment accounts; keep cash and transfer
 * streams separate, and never fold account gap semantics into portfolio gaps. */
export function readAccountPerformanceFlows(db:DatabaseSync,accountId?:string){
 // The optional predicate is fixed SQL, never interpolated user input.
 const scope=accountId===undefined?"":" AND account_id = ?";
 const args=accountId===undefined?[]:[accountId];
 const cash=byAccount(db.prepare(`
        SELECT account_id, kind, category, occurred_at, amount_czk
        FROM transactions t
        WHERE account_id IN (SELECT id FROM accounts WHERE type IN ('brokerage', 'crypto', 'p2p'))${scope}
          AND amount_czk IS NOT NULL
          AND (
            (
              kind IN ('deposit', 'withdrawal')
              AND (
                flow_scope = 'external'
                OR (
                  flow_scope = 'legacy'
                  AND provider IN ('kraken', 'investown', 'mintos')
                )
              )
            )
            OR (
              kind = 'income'
              AND category IN (
                'card_cashback',
                'external_reward',
                'referral_reward',
                'campaign_reward'
              )
              AND (
                flow_scope = 'external'
                OR provider IN ('investown', 'mintos')
              )
            )
          )
        ORDER BY account_id, occurred_at ASC, t.rowid ASC
      `).all(...args));
 const transfers=byAccount(db.prepare(`
        SELECT
          account_id, provider, occurred_at, amount_czk, transfer_value_czk,
          flow_scope, category
        FROM transactions t
        WHERE account_id IN (SELECT id FROM accounts WHERE type IN ('brokerage', 'crypto', 'p2p'))${scope}
          AND kind = 'transfer'
          AND (
            transfer_value_czk IS NOT NULL
            OR (
              provider = 'trading212'
              AND flow_scope = 'internal'
              AND category IN ('internal_transfer', 'internal_transfer:cfd')
              AND amount_czk IS NOT NULL
            )
          )
        ORDER BY account_id, occurred_at ASC, t.rowid ASC
      `).all(...args));
 const gaps=new Map(db.prepare(`
        SELECT
          account_id, COUNT(*) AS count,
          SUM(
            CASE
              WHEN kind IN ('deposit', 'withdrawal', 'adjustment')
                AND amount_czk IS NOT NULL
              THEN ABS(amount_czk)
              ELSE 0
            END
          ) AS known_value_czk
        FROM transactions t
        WHERE account_id IN (SELECT id FROM accounts WHERE type IN ('brokerage', 'crypto', 'p2p'))${scope}
          AND flow_scope = 'unclassified'
          AND (
            kind IN ('deposit', 'withdrawal', 'adjustment')
            OR (
              kind = 'transfer'
              AND transfer_value_czk IS NULL
            )
          )
      
        GROUP BY account_id`).all(...args).map(row=>[String(row.account_id),row]));
 return {cash,transfers,gaps};
}
