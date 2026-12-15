import { spawnSync } from "node:child_process";
import { mkdir, writeFile, access } from "node:fs/promises";
import { createHash } from "node:crypto";
import os from "node:os";
import path from "node:path";

// SDK-bundled compiler APIs: no package download, generation API, or model process.
const source = String.raw`
using System; using System.IO; using System.Linq; using System.Collections.Generic;
using System.Text.Json; using Microsoft.CodeAnalysis; using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;
class Program {
 static string Id(ISymbol s) => s.OriginalDefinition.GetDocumentationCommentId() ?? s.ToDisplayString();
 static ISymbol Owner(SemanticModel m,int p) { var s=m.GetEnclosingSymbol(p); while(s!=null && (s is IMethodSymbol ms && ms.MethodKind==MethodKind.AnonymousFunction || s is not IMethodSymbol && s is not INamedTypeSymbol && s is not IPropertySymbol && s is not IFieldSymbol && s is not IEventSymbol)) s=s.ContainingSymbol; return s is IMethodSymbol accessor && accessor.AssociatedSymbol!=null?accessor.AssociatedSymbol:s; }
 static void Main(string[] args) {
  var paths=JsonSerializer.Deserialize<string[]>(File.ReadAllText(args[0]))!;
  var trees=paths.Select(p=>CSharpSyntaxTree.ParseText(File.ReadAllText(p),path:p)).ToArray();
  var refs=((string)AppContext.GetData("TRUSTED_PLATFORM_ASSEMBLIES")!).Split(Path.PathSeparator).Select(p=>MetadataReference.CreateFromFile(p));
  var compilation=CSharpCompilation.Create("AInvilSourceIndex",trees,refs,new CSharpCompilationOptions(OutputKind.DynamicallyLinkedLibrary));
  var symbols=new List<object>(); var edges=new List<object>();
  foreach(var tree in trees) {
   var model=compilation.GetSemanticModel(tree); var root=tree.GetRoot();
   foreach(var n in root.DescendantNodes()) {
    bool decl=n is BaseTypeDeclarationSyntax || n is DelegateDeclarationSyntax || n is BaseMethodDeclarationSyntax || n is LocalFunctionStatementSyntax || n is PropertyDeclarationSyntax || n is EventDeclarationSyntax || n is EnumMemberDeclarationSyntax || n is VariableDeclaratorSyntax v && v.Parent?.Parent is BaseFieldDeclarationSyntax;
    if(decl) { var s=model.GetDeclaredSymbol(n); if(s!=null) {var span=tree.GetLineSpan(n.Span); symbols.Add(new {id=Id(s),name=s.Name,kind=s.Kind.ToString(),display=s.ToDisplayString(),file=tree.FilePath,line=span.StartLinePosition.Line+1,endLine=span.EndLinePosition.Line+1,accessibility=s.DeclaredAccessibility.ToString()});} }
    if(n is InvocationExpressionSyntax inv) {
     var info=model.GetSymbolInfo(inv); var target=info.Symbol; var owner=Owner(model,inv.SpanStart); if(owner==null)continue;
     var line=tree.GetLineSpan(inv.Span).StartLinePosition.Line+1;
     if(target!=null && target.Locations.Any(l=>l.IsInSource)) edges.Add(new {from=Id(owner),to=Id(target),type="calls",resolution="Resolved",file=tree.FilePath,line});
     else if(target==null) { var name=inv.Expression is MemberAccessExpressionSyntax ma?ma.Name.Identifier.ValueText:inv.Expression.ToString(); edges.Add(new {from=Id(owner),to="unresolved:"+name,type="calls",resolution="Unresolved",file=tree.FilePath,line}); }
    } else if(n is IdentifierNameSyntax ident) {
     var s=model.GetSymbolInfo(ident).Symbol; var owner=Owner(model,ident.SpanStart);
     if(s!=null && owner!=null && s.Locations.Any(l=>l.IsInSource) && s is not ILocalSymbol && s is not IParameterSymbol && Id(owner)!=Id(s))
      edges.Add(new {from=Id(owner),to=Id(s),type="references",resolution="Resolved",file=tree.FilePath,line=tree.GetLineSpan(ident.Span).StartLinePosition.Line+1});
    }
    if(n is BaseTypeSyntax bt) {var target=model.GetTypeInfo(bt.Type).Type; var parent=bt.Ancestors().OfType<BaseTypeDeclarationSyntax>().FirstOrDefault();var own=parent==null?null:model.GetDeclaredSymbol(parent); if(target!=null && own!=null && target.Locations.Any(l=>l.IsInSource))edges.Add(new {from=Id(own),to=Id(target),type=target.TypeKind==TypeKind.Interface?"implements":"inherits",resolution="Resolved",file=tree.FilePath,line=tree.GetLineSpan(bt.Span).StartLinePosition.Line+1});}
   }
  }
  var errors=compilation.GetDiagnostics().Where(d=>d.Severity==DiagnosticSeverity.Error).ToArray();
  Console.Write(JsonSerializer.Serialize(new {symbols,edges,diagnostics=new {errorCount=errors.Length,samples=errors.Take(8).Select(d=>d.ToString()),note="Source compilation uses platform assemblies, not Unity/project package assemblies. Unresolved relationships are not certified."}}));
 }
}`;

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: "utf8", windowsHide: true, maxBuffer: 96 * 1024 * 1024, timeout: 120000, ...options });
  if (result.error || result.status !== 0) throw new Error(`Roslyn analyzer: ${result.error?.message || result.stderr || result.stdout}`);
  return result.stdout;
}

export async function analyzeCSharp(files) {
  if (!files.length) return { symbols: [], edges: [], diagnostics: { errorCount: 0, samples: [] }, analyzer: "Roslyn" };
  const sdks = run("dotnet", ["--list-sdks"]).trim().split(/\r?\n/).map((s) => /^(\S+) \[(.+)\]$/.exec(s)).filter(Boolean);
  if (!sdks.length) throw new Error("A .NET SDK is required for C# semantic indexing. Install an SDK, then retry.");
  const [, version, sdkRoot] = sdks.at(-1);
  const major = Number(version.split(".")[0]);
  const signature = createHash("sha256").update(source + version).digest("hex").slice(0, 16);
  const folder = path.join(os.tmpdir(), "ainvil-roslyn-index", signature);
  const binary = path.join(folder, "out", "IndexAnalyzer.dll");
  try { await access(binary); } catch {
    await mkdir(folder, { recursive: true });
    const roslyn = path.join(sdkRoot, version, "Roslyn", "bincore");
    const xml = (s) => s.replaceAll("&", "&amp;").replaceAll('"', "&quot;");
    await writeFile(path.join(folder, "IndexAnalyzer.csproj"), `<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><OutputType>Exe</OutputType><TargetFramework>net${major}.0</TargetFramework><Nullable>disable</Nullable><ImplicitUsings>enable</ImplicitUsings></PropertyGroup><ItemGroup><Reference Include="Microsoft.CodeAnalysis"><HintPath>${xml(path.join(roslyn, "Microsoft.CodeAnalysis.dll"))}</HintPath></Reference><Reference Include="Microsoft.CodeAnalysis.CSharp"><HintPath>${xml(path.join(roslyn, "Microsoft.CodeAnalysis.CSharp.dll"))}</HintPath></Reference></ItemGroup></Project>`);
    await writeFile(path.join(folder, "Program.cs"), source);
    await writeFile(path.join(folder, "global.json"), JSON.stringify({ sdk: { version, rollForward: "disable" } }));
    await writeFile(path.join(folder, "NuGet.Config"), '<configuration><packageSources><clear /></packageSources></configuration>');
    run("dotnet", ["build", "IndexAnalyzer.csproj", "--configfile", "NuGet.Config", "-o", "out", "--nologo", "-v", "quiet"], { cwd: folder });
  }
  const manifest = path.join(folder, `files-${process.pid}-${Date.now()}.json`);
  await writeFile(manifest, JSON.stringify(files));
  try {
    const result = JSON.parse(run("dotnet", [binary, manifest]));
    return { ...result, analyzer: "Roslyn", sdkVersion: version };
  } finally {
    const { unlink } = await import("node:fs/promises");
    await unlink(manifest).catch(() => {});
  }
}
