import path from "node:path";
import {readFile,realpath,writeFile,link,unlink} from "node:fs/promises";
import {createHash,randomUUID} from "node:crypto";
import {writeArtifact} from "./artifact-io.mjs";
import {validateUiAuthoring,uiAuthoringHash} from "./ui-ux.mjs";
const hash=bytes=>createHash("sha256").update(bytes).digest("hex");
async function destination(projectRoot,relativePath){
  if(typeof relativePath!=="string"||path.isAbsolute(relativePath)||relativePath.includes("\\")||!relativePath.endsWith(".ui-bundle.json")||relativePath.split("/").some(p=>["..",".",""].includes(p)))throw new Error("Use a project-relative .ui-bundle.json path");
  const root=await realpath(projectRoot),file=path.join(root,relativePath),parent=await realpath(path.dirname(file));
  const inside=p=>{const r=path.relative(root,p);return r!==".."&&!r.startsWith(`..${path.sep}`)&&!path.isAbsolute(r);};
  if(!inside(parent))throw new Error("UI authoring path escapes project");
  try{if(!inside(await realpath(file)))throw new Error("UI authoring file escapes project");}catch(e){if(e.code!=="ENOENT")throw e;}
  return file;
}
export async function loadUiAuthoring({projectRoot,relativePath}){
  const file=await destination(projectRoot,relativePath),bytes=await readFile(file);if(bytes.length>4*1024*1024)throw new Error("UI authoring file exceeds 4MB");
  const bundle=JSON.parse(bytes.toString("utf8"));validateUiAuthoring(bundle);return {bundle,relativePath,fileHash:hash(bytes),sourceHash:uiAuthoringHash(bundle)};
}
export async function saveUiAuthoring({projectRoot,relativePath,bundle,expectedFileHash,create=false}){
  validateUiAuthoring(bundle);const file=await destination(projectRoot,relativePath),text=JSON.stringify(bundle,null,2)+"\n";
  if(Buffer.byteLength(text)>4*1024*1024)throw new Error("UI authoring file exceeds 4MB");
  if(create===true){
    if(expectedFileHash)throw new Error("Creation cannot replace a loaded document");
    const temporary=`${file}.${randomUUID()}.tmp`;try{await writeFile(temporary,text,{flag:"wx"});await link(temporary,file);}finally{await unlink(temporary).catch(()=>{});}
  }else{
    if(typeof expectedFileHash!=="string"||hash(await readFile(file))!==expectedFileHash)throw new Error("UI document changed; reload before saving");
    await writeArtifact(file,text);
  }
  return {relativePath,fileHash:hash(Buffer.from(text)),sourceHash:uiAuthoringHash(bundle),persisted:true,unityApplied:false};
}
