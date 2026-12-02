// Chargé par change-report.py, dépendances du runtime Codex, sans dépendance du produit.
import fs from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
const {FileBlob,SpreadsheetFile}=await import(pathToFileURL(process.argv[3]).href);
const dest=resolve('rapport_changes_plugsocial.xlsx');
const rows=JSON.parse(await fs.readFile(process.argv[2],'utf8'));
const workbook=await SpreadsheetFile.importXlsx(await FileBlob.load(dest));
const sheet=workbook.worksheets.getItem('Changements');
const table=sheet.tables.items.find(t=>t.name==='ChangesTable');
if(!table)throw new Error('Table historique absente');
const before=table.getDataRows().length;
if(rows.length){
  table.rows.add(null,rows.map(r=>[new Date(r[0]+'T00:00:00Z'),...r.slice(1)]));
  const range=sheet.getRange(`A${before+2}:F${before+rows.length+1}`);
  range.format.font={name:'Arial',size:11,color:'#172B4D'};
  range.format.wrapText=true;
  range.format.verticalAlignment='top';
  range.format.rowHeight=58;
  sheet.getRange(`A${before+2}:A${before+rows.length+1}`).setNumberFormat('dd/mm/yyyy');
}
workbook.recalculate();
const start=rows.length?before+2:2;
const end=Math.min(start+4,before+rows.length+1);
console.log((await workbook.inspect({kind:'table',range:`Changements!A${start}:E${end}`,include:'values',tableMaxRows:5,tableMaxCols:5,maxChars:1800})).ndjson);
const preview=await workbook.render({sheetName:'Changements',range:`A${start}:E${end}`,scale:1.3,format:'png'});
await fs.writeFile(resolve('.local/journal-final.png'),new Uint8Array(await preview.arrayBuffer()));
const output=await SpreadsheetFile.exportXlsx(workbook);
await output.save(dest);
console.log(JSON.stringify({rows:before+rows.length,added:rows.length,engine:'Artifact Tool'}));
