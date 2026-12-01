import {pathToFileURL} from "node:url";

export function requireSupportedNode(version) {
  const match=/^v?(\d+)\.\d+\.\d+(?:[-+].*)?$/.exec(version);
  if(!match || Number(match[1])<24) throw Error("Node.js 24 or newer is required.");
}

export async function checkRuntime(version=process.version, loadSqlite=()=>import("node:sqlite")) {
  requireSupportedNode(version);
  let db;
  try {
    const {DatabaseSync}=await loadSqlite();
    db=new DatabaseSync(":memory:");
    db.exec("CREATE TABLE preflight (id INTEGER PRIMARY KEY, value TEXT NOT NULL); BEGIN; INSERT INTO preflight VALUES (1, 'ok');");
    if(db.prepare("SELECT value FROM preflight WHERE id=1").get()?.value!=="ok")throw Error("read-back");
    db.exec("ROLLBACK;");
    if(db.prepare("SELECT COUNT(*) AS n FROM preflight").get()?.n!==0)throw Error("rollback");
  }catch{
    throw Error("The Node.js SQLite runtime failed its in-memory transaction check. Repair or update Node.js.");
  }finally{db?.close();}
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  try{
    await checkRuntime();
    console.log("FinanceOS runtime ready: Node.js "+process.version+"; SQLite transaction verified.");
  }catch(error){
    console.error(error instanceof Error?error.message:"FinanceOS runtime check failed.");
    process.exitCode=1;
  }
}
