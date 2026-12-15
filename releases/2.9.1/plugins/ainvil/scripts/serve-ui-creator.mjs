#!/usr/bin/env node
// Same-origin local Creator host. No CORS, browser credentials, external services or model calls.
import http from "node:http";
import {randomBytes} from "node:crypto";
import {readFile} from "node:fs/promises";
import {fileURLToPath} from "node:url";
import path from "node:path";
import {createUiSyncSession,createUiRpc} from "../core/ui-sync.mjs";

export async function startUiCreatorHost({projectRoot,port=0,rpc,unityUrl}={}){
  const sync=await createUiSyncSession({projectRoot,rpc:rpc||createUiRpc(unityUrl)}),token=randomBytes(32).toString("hex");
  const directory=fileURLToPath(new URL("../ui-creator/",import.meta.url));let origin;
  let busy=false;
  const server=http.createServer(async(req,res)=>{
    const json=(code,value)=>{res.writeHead(code,{"content-type":"application/json","cache-control":"no-store","x-content-type-options":"nosniff"});res.end(JSON.stringify(value));};
    try{
      if(req.headers.host!==new URL(origin).host||req.headers.origin&&req.headers.origin!==origin||req.headers["sec-fetch-site"]==="cross-site")return json(403,{error:"Same-origin local host required"});
      if(req.method==="GET"&&req.url==="/api/session")return json(200,{token,projectRoot});
      if(req.method==="POST"&&req.url.startsWith("/api/")){
        if(req.headers["x-ainvil-token"]!==token)return json(403,{error:"Session token required"});
        if(!req.headers["content-type"]?.startsWith("application/json"))return json(415,{error:"JSON required"});
        const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>4*1024*1024)return json(413,{error:"Payload exceeds 4MB"});chunks.push(chunk);}
        const body=JSON.parse(Buffer.concat(chunks).toString("utf8")||"{}");
        const operation={"/api/status":"status","/api/observe":"observe","/api/synchronize":"synchronize","/api/direction":"direction","/api/load":"load","/api/save":"save"}[req.url];if(!operation)return json(404,{error:"Unknown operation"});
        if(busy)return json(409,{error:"Another Unity UI operation is active"});busy=true;
        try{return json(200,await sync[operation](body));}finally{busy=false;}
      }
      const files={"/":"index.html","/index.html":"index.html","/app.js":"app.js","/data-tools.js":"data-tools.js","/contracts.js":"contracts.js","/styles.css":"styles.css"},file=files[req.url];
      if(req.method!=="GET"||!file)return json(404,{error:"Not found"});
      const content=await readFile(path.join(directory,file));res.writeHead(200,{"content-type":file.endsWith(".html")?"text/html; charset=utf-8":file.endsWith(".css")?"text/css":"text/javascript","cache-control":"no-store","x-content-type-options":"nosniff","content-security-policy":"default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'"});res.end(content);
    }catch(error){json(400,{error:error.message});}
  });
  server.requestTimeout=35000;
  await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(port,"127.0.0.1",resolve);});origin=`http://127.0.0.1:${server.address().port}`;
  return {url:origin,close:()=>new Promise((resolve,reject)=>{server.close(e=>e?reject(e):resolve());server.closeIdleConnections();})};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const args=process.argv.slice(2),get=k=>args[args.indexOf(k)+1];
  if(!args.includes("--project"))throw new Error("Usage: node serve-ui-creator.mjs --project <absolute Unity project> [--port 0]");
  const host=await startUiCreatorHost({projectRoot:get("--project"),port:args.includes("--port")?Number(get("--port")):0});
  console.log(`UI Creator: ${host.url}`);for(const signal of ["SIGINT","SIGTERM"])process.on(signal,async()=>{await host.close();process.exit(0);});
}
