/** Fixed SQL fragments, never interpolate user input. All performance callers alias transactions as t. */
export const VALID_CZK = "(typeof(t.amount_czk) IN ('integer','real') AND ABS(t.amount_czk)<=1.7976931348623157e308)";
export const VALID_TRANSFER_CZK = "(typeof(t.transfer_value_czk) IN ('integer','real') AND ABS(t.transfer_value_czk)<=1.7976931348623157e308)";
export const MISSING_EXTERNAL_CZK = `(
 NOT ${VALID_CZK} AND (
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
 (t.kind='transfer' AND t.provider='trading212' AND t.flow_scope='internal'
   AND t.category='internal_transfer:cfd' AND NOT ${VALID_TRANSFER_CZK} AND NOT ${VALID_CZK})
 OR
 (t.flow_scope='unclassified' AND t.kind IN ('deposit','withdrawal','transfer','adjustment'))
 OR ${MISSING_EXTERNAL_CZK}
 OR (t.kind='transfer' AND t.transfer_value_czk IS NOT NULL AND NOT ${VALID_TRANSFER_CZK})
)`;
export const ACCOUNT_FLOW_GAP = `(
 (t.flow_scope='unclassified' AND (
   t.kind IN ('deposit','withdrawal','adjustment') OR
   (t.kind='transfer' AND NOT ${VALID_TRANSFER_CZK})
 ))
 OR ${MISSING_EXTERNAL_CZK}
 OR (t.kind='transfer' AND t.transfer_value_czk IS NOT NULL AND NOT ${VALID_TRANSFER_CZK})
 OR (t.kind='transfer' AND t.provider='trading212' AND t.flow_scope='internal'
   AND t.category IN ('internal_transfer','internal_transfer:cfd')
   AND NOT ${VALID_TRANSFER_CZK} AND NOT ${VALID_CZK})
)`;
