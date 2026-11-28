import {build} from "esbuild";
import {createHash} from "node:crypto";
import {readFile,writeFile} from "node:fs/promises";

const folder="pilot/workspaces";
await build({entryPoints:[folder+"/workspace.js"],outfile:folder+"/dashboard.js",bundle:true,
  minify:true,target:"es2020",format:"esm",platform:"browser"});
await build({stdin:{contents:'@import "./style.css"; @import "./owners.css"; @import "./operations.css";',resolveDir:process.cwd()+"/"+folder,loader:"css"},
  outfile:folder+"/dashboard.css",bundle:true,minify:true,external:["/brand/*"]});
for(const file of [folder+"/index.html","en/"+folder+"/index.html"]){
  let html=await readFile(file,"utf8");
  for(const asset of ["dashboard.js","dashboard.css"]){
    const hash=createHash("sha256").update(await readFile(folder+"/"+asset)).digest("hex").slice(0,12);
    const path="/"+folder+"/"+asset;
    const pattern=new RegExp(path.replaceAll(".","\\.")+"(?:\\?v=[a-f0-9]+)?\"","g");
    html=html.replace(pattern,path+"?v="+hash+'"');
  }
  await writeFile(file,html);
  const alias=file.replace("pilot/workspaces/","pilot/");
  const localized=html.replace(/href="(\/en)?\/pilot\/workspaces\/"/g,'href="$1/pilot/"');
  await writeFile(alias,localized);
}
