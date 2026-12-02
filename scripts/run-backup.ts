import { backupDatabase } from "../packages/core/src/windows";
import { getDb } from "../packages/db/src/index";
async function main(){try{const result=await backupDatabase();console.log(`Sauvegarde créée : ${result.file}`);}finally{await getDb().$disconnect();}}
void main().catch(()=>{console.error("Sauvegarde échouée. Vérifiez pg_dump et la connexion.");process.exitCode=1;});
