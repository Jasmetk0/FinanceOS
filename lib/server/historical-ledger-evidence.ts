/** Shared SQL fragments for recorded historical quantity evidence.
 * Aliases are fixed, not caller-controlled SQL. No inferred timestamp zone.
 * Invalid/unclassifiable metadata is uncertainty, not a confirmed trade.
 */
export const HISTORICAL_EVENT_DAY_SQL=`
 CASE WHEN length(t.occurred_at)>=10
   AND substr(t.occurred_at,1,10)=date(substr(t.occurred_at,1,10),'+0 days')
   AND (length(t.occurred_at)=10 OR substr(t.occurred_at,11,1) IN ('T',' '))
   THEN substr(t.occurred_at,1,10) ELSE NULL END`;
export const HISTORICAL_METADATA_STATE_SQL=`
 CASE WHEN t.raw_json IS NULL OR trim(t.raw_json)='' THEN 0
   WHEN json_valid(t.raw_json) THEN CASE
     WHEN json_type(t.raw_json)<>'object' THEN 2
     WHEN json_type(t.raw_json,'$.enrichmentOnly')='true' THEN 1
     WHEN json_type(t.raw_json,'$.enrichmentOnly') IS NULL OR json_type(t.raw_json,'$.enrichmentOnly')='false' THEN 0
     ELSE 2 END
   ELSE 2 END`;
export const VALID_HISTORY_QUANTITY_SQL=`
 typeof(quantity) IN ('integer','real') AND CAST(quantity AS REAL)<>0
 AND ABS(CAST(quantity AS REAL))<=1.7976931348623157e308`;
