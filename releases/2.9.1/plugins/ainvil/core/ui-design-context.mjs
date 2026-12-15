import path from "node:path";
import {realpath,readFile,stat} from "node:fs/promises";
import {createHash} from "node:crypto";

// Read only a contained project document. Metadata is not proof its contents were reviewed.
export async function loadUiDesignContext({projectRoot,profile,maxChars=12000}){
  if(!Number.isSafeInteger(maxChars)||maxChars<256||maxChars>50000)throw new Error("Invalid direction context budget");
  if(!profile?.direction)return {status:"MissingDirection",loaded:false,reviewed:false};
  const root=await realpath(projectRoot),direction=profile.direction,ref=direction.ref;
  if(typeof ref!=="string"||path.isAbsolute(ref)||ref.includes("\\")||ref.split("/").some(p=>["..",".",""].includes(p)))throw new Error("Direction reference must be a contained project-relative path");
  let file;try{file=await realpath(path.join(root,ref));}catch(e){if(e.code==="ENOENT")return {status:"MissingDocument",ref,loaded:false,reviewed:false};throw e;}
  const relative=path.relative(root,file);if(relative===".."||relative.startsWith(`..${path.sep}`)||path.isAbsolute(relative))throw new Error("Direction document escapes project");
  if((await stat(file)).size>256000)return {status:"NeedsContextSplit",ref,loaded:false,reviewed:false};
  const content=await readFile(file,"utf8"),sha256=createHash("sha256").update(content).digest("hex");
  if(content.length>maxChars)return {status:"NeedsContextSplit",ref,sha256,requiredChars:content.length,maxChars,loaded:false,reviewed:false};
  const isHash=/^[a-f0-9]{64}$/i.test(direction.revision);
  return {status:isHash?(direction.revision.toLowerCase()===sha256?"VersionMatched":"StaleDirection"):"LoadedUnverifiedRevision",ref,sha256,declaredRevision:direction.revision,content,chars:content.length,loaded:true,reviewed:false};
}
