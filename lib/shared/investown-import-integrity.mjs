const text = value => String(value ?? "").trim();

/** A provider ID identifies one economic row. Hash-identified rows deliberately
 * retain multiplicity because equal, separately booked movements can be real. */
export function deduplicateInvestownRows(prepared) {
  const identities = new Map();
  const rows = [];
  let duplicateRows = 0;
  for (const item of prepared) {
    const row = item.row;
    const externalId = text(row.externalId);
    if (!externalId) { rows.push(item); continue; }
    const sourceDay = text(row.sourceDate || row.occurredAt).match(/^(\d{4}-\d{2}-\d{2})/)?.[1] ??
      item.occurredIso.slice(0, 10);
    const signature = JSON.stringify([
      item.occurredIso, item.amount, item.currency, sourceDay,
      text(row.type), text(row.description), text(row.loanName),
      text(row.projectName), text(row.projectUrl), text(row.projectType),
    ]);
    const previous = identities.get(externalId);
    if (previous !== undefined) {
      if (previous !== signature) {
        throw Error("Conflicting Investown rows share the same transaction ID. Nothing was imported.");
      }
      duplicateRows++;
      continue;
    }
    identities.set(externalId, signature);
    rows.push(item);
  }
  return { rows, duplicateRows };
}

export function investownAmountCzk(amount, currency, rates) {
  const rate = rates.get(currency);
  const value = amount * rate;
  if (!Number.isFinite(amount) || !Number.isFinite(rate) || rate <= 0 || !Number.isFinite(value)) {
    throw Error("Investown valuation requires finite amounts and a valid exchange rate.");
  }
  return value;
}

/** Wallet balances and principal are native currency units. Historical CZK
 * cash flows are separate evidence and must never be converted a second time. */
export function valueInvestownBalances(prepared, projects, accountCurrency, rates) {
  const accountRate = investownAmountCzk(1, accountCurrency, rates);
  const wallets = new Map();
  for (const item of prepared) wallets.set(item.currency, (wallets.get(item.currency) ?? 0) + item.amount);
  let walletCzk = 0, principalCzk = 0, reservedCzk = 0;
  for (const [currency, amount] of wallets) walletCzk += investownAmountCzk(amount, currency, rates);
  for (const project of projects) {
    principalCzk += investownAmountCzk(Math.max(0, project.principal), project.currency, rates);
    reservedCzk += investownAmountCzk(Math.max(0, project.reserved), project.currency, rates);
  }
  const investedCzk = principalCzk + reservedCzk;
  const result = {
    accountRate, walletCzk, principalCzk, reservedCzk, investedCzk,
    wallet: walletCzk / accountRate, principal: principalCzk / accountRate,
    reserved: reservedCzk / accountRate, invested: investedCzk / accountRate,
  };
  if (!Object.values(result).every(Number.isFinite)) {
    throw Error("Investown valuation exceeds the supported numeric range.");
  }
  return result;
}

/** Account-currency presentation keeps same-currency amounts unchanged. Other
 * currency flows use the current cross rate. Historical CZK ledger evidence is
 * deliberately not an input and remains reported separately. */
export function investownAmountInAccountCurrency(amount, currency, accountCurrency, rates) {
  const accountRate = investownAmountCzk(1, accountCurrency, rates);
  const converted = investownAmountCzk(amount, currency, rates);
  const value = currency === accountCurrency ? amount : converted / accountRate;
  if (!Number.isFinite(value)) throw Error("Investown valuation exceeds the supported numeric range.");
  return value;
}
