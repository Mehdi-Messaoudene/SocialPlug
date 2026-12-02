import "dotenv/config";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { resolve } from "node:path";
const client=new Client({name:"socialplug-stdio-check",version:"0.2.0"});
try{await client.connect(new StdioClientTransport({command:process.execPath,args:[`--env-file=${resolve('.env')}`,resolve('packages/mcp/dist/bridge.js')],stderr:"pipe"}));const tools=await client.listTools();const result=await client.callTool({name:"whoami",arguments:{}});if(result.isError)throw new Error("whoami a échoué");console.log(JSON.stringify({transport:"stdio vers HTTP",tools:tools.tools.length,whoami:"ok",prompts:(await client.listPrompts()).prompts.map(p=>p.name)}));}finally{await client.close();}
