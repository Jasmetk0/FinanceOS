// Synthetic data only. It models the observed SpreadsheetML schema, never an
// issuer download or portfolio from an owner account.
export const workbookIdentity={
  isin:"IE00B5BMR087",fundName:"iShares Core S&P 500 UCITS ETF",
  benchmark:"S&P 500 Index",currency:"USD",income:"Accumulating",
};
export const workbookColumns=["Issuer Ticker","Name","Sector","Asset Class","Market Value",
  "Weight (%)","Notional Value","Nominal","Market Currency"];
export const workbookFooter="Detailed Holdings and Analytics contains detailed portfolio holdings information and select analytics.";
export const escapeXml=value=>String(value).replaceAll("&","&amp;").replaceAll("<","&lt;")
  .replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&apos;");
export function workbookRow(cells){
  return "<ss:Row>"+cells.map(value=>'<ss:Cell><ss:Data ss:Type="String">'+escapeXml(value)+"</ss:Data></ss:Cell>").join("")+"</ss:Row>";
}
export function workbookSheet(name,rows){
 return '<ss:Worksheet ss:Name="'+escapeXml(name)+'"><ss:Table>'+rows.map(workbookRow).join("")+"</ss:Table></ss:Worksheet>";
}
export function workbookPositions(){
 return [
  ...Array.from({length:10},(_,i)=>["S"+i,i===0?"Synthetic & Co":"Synthetic "+i,"Information Technology","Equity","USD 98.00","9.80","98.00","1.00","USD"]),
  ["USD","USD CASH","Cash and/or Derivatives","Cash","USD 19.00","1.90","19.00","19.00","USD"],
  ["BZFUT","CASH COLLATERAL","Cash and/or Derivatives","Cash Collateral and Margins","USD 1.00","0.10","1.00","1.00","USD"],
  ["USD","USD/MXN","Cash and/or Derivatives","FX","USD -0.001","0.00","-0.001","20.00","MXN"],
  ["ESZ6","S&P500 EMINI DEC 26","Cash and/or Derivatives","Futures","USD 0.00","0.00","100.00","1.00","USD"],
 ];
}
export function workbookFixture({identity=workbookIdentity,date="10/Dec/2026",
 positions=workbookPositions(),columns=workbookColumns,count=10,
 countDate=date,footer=true,literalMarketing=false,extraSheets="",
 fundNav="1000.00",fundNavCurrency=identity.currency,fundNavDate=date,omitFundNav=false}={}){
 let xml='<?xml version="1.0"?>\n<ss:Workbook xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">'+
  '<ss:Styles><ss:Style ss:ID="Title"><ss:Font ss:Bold="1"/></ss:Style></ss:Styles>'+
  workbookSheet("Fund Header",[[identity.fundName],[],["NAV as of "+date]])+
  workbookSheet("Key Facts",[
   ...(omitFundNav?[]:[["Net Assets of Fund",fundNavCurrency+" "+fundNav,"as of "+fundNavDate]]),
   ["ISIN",identity.isin],[identity.baseCurrencyLabel??"Base Currency",identity.currency],["Share Class Currency",identity.currency],
   ["Use of Income",identity.income],["Benchmark Index",identity.benchmark],["Asset Class","Equity"],
  ])+
  workbookSheet("Portfolio Characteristics",[["Number of Holdings",String(count),"as of "+countDate]])+
  workbookSheet("Holdings",[["All"],["as of",date],columns,...positions,[],...(footer?[[workbookFooter]]:[])])+
  extraSheets+"</ss:Workbook>";
 if(literalMarketing){
  for(const name of [identity.fundName,identity.benchmark]){
   xml=xml.replaceAll('ss:Type="String">'+escapeXml(name)+"</ss:Data>",
     'ss:Type="String">'+name+"</ss:Data>");
  }
 }
 return xml;
}
