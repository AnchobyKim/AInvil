using System;
using System.IO;
using System.Linq;
using UnityEditor;
using UnityEditor.Build;
using UnityEditor.Build.Reporting;
using UnityEngine;

namespace Codex.UnityBridge.Editor
{
    public static class AInvilWindowsBuild
    {
        [Serializable]
        private sealed class BuildRequest
        {
            public string profile;
            public string outputDirectory;
            public string executable;
            public string[] scenes;
            public bool allowDebugging;
        }

        [Serializable]
        private sealed class BuildReceipt
        {
            public string engine = "Unity";
            public string engineVersion;
            public string target;
            public string profile;
            public string scriptingBackend;
            public string managedStrippingLevel;
            public string entrypoint;
            public bool development;
            public bool debugging;
            public string result;
            public int errors;
            public int warnings;
            public string[] scenes;
        }

        public static void Run()
        {
            var args = Environment.GetCommandLineArgs();
            var option = Array.IndexOf(args, "-ainvilBuildRequest");
            if (option < 0 || option == args.Length - 1)
                throw new BuildFailedException("Use -ainvilBuildRequest followed by a JSON request file.");

            var request = JsonUtility.FromJson<BuildRequest>(File.ReadAllText(args[option + 1]));
            if (request == null || (request.profile != "Development" && request.profile != "Validation" &&
                request.profile != "Release"))
                throw new BuildFailedException("Choose Development, Validation or Release.");
            if (request.allowDebugging && request.profile != "Development")
                throw new BuildFailedException("Script debugging is limited to the Development profile.");
            if (request.scenes == null || request.scenes.Length == 0 ||
                request.scenes.Distinct(StringComparer.OrdinalIgnoreCase).Count() != request.scenes.Length ||
                request.scenes.Any(scene => scene == null || !scene.StartsWith("Assets/", StringComparison.Ordinal) ||
                    !scene.EndsWith(".unity", StringComparison.OrdinalIgnoreCase) ||
                    AssetDatabase.LoadAssetAtPath<SceneAsset>(scene) == null))
                throw new BuildFailedException("Declare unique project scene asset paths in build order.");
            if (string.IsNullOrWhiteSpace(request.executable) || request.executable != Path.GetFileName(request.executable) ||
                !request.executable.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) ||
                request.executable.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0)
                throw new BuildFailedException("Provide a simple .exe filename.");
            if (string.IsNullOrWhiteSpace(request.outputDirectory) || !Path.IsPathRooted(request.outputDirectory))
                throw new BuildFailedException("Use an absolute output directory.");

            var output = Path.GetFullPath(request.outputDirectory);
            var receiptPath = output.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar) + ".build.json";
            if (Directory.Exists(output) || File.Exists(output) || File.Exists(receiptPath))
                throw new BuildFailedException("Use a new output directory and build receipt path.");
            const BuildTarget target = BuildTarget.StandaloneWindows64;
            if (EditorUserBuildSettings.activeBuildTarget != target ||
                !BuildPipeline.IsBuildTargetSupported(BuildTargetGroup.Standalone, target))
                throw new BuildFailedException("Select Windows 64-bit as the active build target and install its build module.");

            var backend = PlayerSettings.GetScriptingBackend(NamedBuildTarget.Standalone);
            if (request.profile == "Release" && backend != ScriptingImplementation.IL2CPP)
                throw new BuildFailedException("The Release profile requires the Windows IL2CPP module and scripting backend.");

            var options = request.profile == "Release" ? BuildOptions.None : BuildOptions.Development;
            if (request.allowDebugging)
                options |= BuildOptions.AllowDebugging;
            Directory.CreateDirectory(output);
            var report = BuildPipeline.BuildPlayer(new BuildPlayerOptions
            {
                target = target, scenes = request.scenes, options = options,
                locationPathName = Path.Combine(output, request.executable)
            });
            var summary = report.summary;
            var receipt = new BuildReceipt
            {
                engineVersion = Application.unityVersion, target = summary.platform.ToString(),
                profile = request.profile, scriptingBackend = backend.ToString(),
                managedStrippingLevel = PlayerSettings.GetManagedStrippingLevel(NamedBuildTarget.Standalone).ToString(),
                entrypoint = request.executable, development = (summary.options & BuildOptions.Development) != 0,
                debugging = (summary.options & BuildOptions.AllowDebugging) != 0,
                result = summary.result.ToString(), errors = summary.totalErrors, warnings = summary.totalWarnings,
                scenes = request.scenes
            };
            using (var stream = new FileStream(receiptPath, FileMode.CreateNew))
            using (var writer = new StreamWriter(stream))
                writer.Write(JsonUtility.ToJson(receipt, true));
            if (summary.result != BuildResult.Succeeded)
                throw new BuildFailedException("Windows player build failed. See " + receiptPath);
        }
    }
}
