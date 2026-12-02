// Restauration de recette uniquement dans une nouvelle base dédiée, sans remplacer les données.
import "dotenv/config";
import pg from "pg";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { existsSync } from "node:fs";
const source=new URL(process.env.DATABASE_URL);
if(source.hostname!=="127.0.0.1"||source.port!=="55439")throw new Error("La recette de restauration utilise uniquement le cluster local 55439.");
const dump=resolve(process.argv[2]??"");if(!existsSync(dump)||!dump.endsWith(".dump"))throw new Error("Indiquer un fichier .dump existant.");
const target="socialplug_restore_test";
const admin=new pg.Client({connectionString:source.toString()});await admin.connect();
try{if((await admin.query("SELECT 1 FROM pg_database WHERE datname=$1",[target])).rowCount)throw new Error("socialplug_restore_test existe déjà. Elle est conservée ; choisir de la supprimer manuellement après inspection.");await admin.query('CREATE DATABASE "socialplug_restore_test"');}finally{await admin.end();}
const result=spawnSync(process.env.PG_RESTORE_PATH??"C:/Program Files/PostgreSQL/16/bin/pg_restore.exe",["--no-owner","--no-acl","--exit-on-error","--dbname",target,dump],{windowsHide:true,stdio:"ignore",env:{...process.env,PGHOST:source.hostname,PGPORT:source.port,PGUSER:decodeURIComponent(source.username),PGPASSWORD:decodeURIComponent(source.password)}});
if(result.status!==0)throw new Error("Restauration échouée. La base de recette est conservée pour diagnostic.");
source.pathname="/"+target;const check=new pg.Client({connectionString:source.toString()});await check.connect();
try{const count=await check.query('SELECT count(*)::int AS n FROM "Profile"');console.log(JSON.stringify({restoration:"ok",database:target,profiles:count.rows[0].n,sourceUnchanged:true}));}finally{await check.end();}
