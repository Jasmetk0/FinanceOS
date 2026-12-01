/** Fixed internal SQL fragment. All callers alias transactions as t.
 * Missing CZK on a classified capital flow is an unresolved performance gap,
 * not zero. Keep existing account/portfolio transfer semantics distinct. */
export const MISSING_EXTERNAL_CZK = `(
 t.amount_czk IS NULL AND (
   (t.kind IN ('deposit','withdrawal') AND (
      t.flow_scope='external' OR
      (t.flow_scope='legacy' AND t.provider IN ('kraken','investown','mintos'))
   ))
   OR (t.kind='income' AND
     t.category IN ('card_cashback','external_reward','referral_reward','campaign_reward') AND
     (t.flow_scope='external' OR t.provider IN ('investown','mintos'))
   )
 )
)`;
export const PORTFOLIO_FLOW_GAP = `(
 (t.flow_scope='unclassified' AND t.kind IN ('deposit','withdrawal','transfer','adjustment'))
 OR ${MISSING_EXTERNAL_CZK}
)`;
export const ACCOUNT_FLOW_GAP = `(
 (t.flow_scope='unclassified' AND (
   t.kind IN ('deposit','withdrawal','adjustment') OR
   (t.kind='transfer' AND t.transfer_value_czk IS NULL)
 ))
 OR ${MISSING_EXTERNAL_CZK}
 OR (t.kind='transfer' AND t.provider='trading212' AND t.flow_scope='internal'
   AND t.category IN ('internal_transfer','internal_transfer:cfd')
   AND t.transfer_value_czk IS NULL AND t.amount_czk IS NULL)
)`;
