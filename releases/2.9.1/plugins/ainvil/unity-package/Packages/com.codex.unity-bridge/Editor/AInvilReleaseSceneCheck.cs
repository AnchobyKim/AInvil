using UnityEditor;
using UnityEditor.Build;
using UnityEditor.Build.Reporting;
using UnityEngine;
using UnityEngine.SceneManagement;

namespace Codex.UnityBridge.Editor
{
    public sealed class AInvilReleaseSceneCheck : IProcessSceneWithReport
    {
        public int callbackOrder => int.MaxValue;

        public void OnProcessScene(Scene scene, BuildReport report)
        {
            if (report == null || (report.summary.options & BuildOptions.Development) != 0)
                return;

            foreach (var root in scene.GetRootGameObjects())
            foreach (var component in root.GetComponentsInChildren<MonoBehaviour>(true))
            {
                if (component == null)
                    continue;

                var name = component.GetType().Name;
                if (name == "AInvilInputTestBridge" || name == "AInvilRuntimeInputTestBridge" ||
                    name == "AInvilVirtualInputDriver")
                {
                    throw new BuildFailedException($"Release scene '{scene.path}' contains validation component " +
                        $"'{name}' on '{component.gameObject.name}'. Use a release-only scene list.");
                }
            }
        }
    }
}
